import { recruitmentExpiry } from "../shared/recruitmentExpiry";
import { PUBLIC_RECRUITMENT_CONSENT_VERSION, isPublicRecruitmentEligible, publicRecruitmentSummary } from "../shared/publicRecruitment";
import { countUnreadDmForReminder } from "./_core/unreadDm";
import { canReceiveNotification, notificationPreferences, type NotificationEvent, type NotificationChannel, type NotificationPreferences } from "../shared/notificationPreferences";
import {
  eq,
  desc,
  count,
  and,
  or,
  sql,
  notInArray,
  lt,
  gte,
  gt,
  isNotNull,
  lte,
  isNull,
  ne,
  inArray,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { diversifySameDayByPrefecture } from "@shared/regionDiversification";
import { buildPublicPropertyTitle, publicAreaLabel } from "@shared/propertyShareText";
import {
  isDuplicateProperty,
  type DuplicatePropertyCandidate,
} from "@shared/propertyDuplicate";
import {
  InsertUser,
  users,
  properties,
  InsertProperty,
  messages,
  favorites,
  propertyFiles,
  externalFileShares,
  externalFileShareAccesses,
  publicPropertyDocumentAccesses,
  publicPropertyDocumentEvents,
  propertyMemos,
  directMessages,
  dmMessageReactions,
  dmAttachments,
  chatExits,
  pushSubscriptions,
  registrationTokens,
  registrationRequests,
  buyerPreferences,
  propertySearchRequests,
  propertySearchProposals,
  activityLogs,
  generatedDocuments,
  propertyDocumentEvents,
  dmReadStatus,
  propertyExclusions,
  broadcastLogs,
  announcementReads,
  propertyReads,
  propertyViewEvents,
  propertySearchNeedLogs,
  publicPageEvents,
} from "../drizzle/schema";
import {
  CURRENT_LEGAL_VERSION,
  EXTERNAL_LISTING_CONSENT_VERSION,
} from "../shared/legal";
import { isPropertyAttentionWorthy } from "../shared/propertyAttention";
import { isExternalFileShareAvailable } from "./_core/externalFileShareAccess";
import { isSoldPolicyActive, SOLD_RETENTION_MS } from "../shared/soldRetention";

let _db: ReturnType<typeof drizzle> | null = null;
let _migrationsDone = false;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function checkDatabaseHealth() {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

export async function runStartupMigrations() {
  if (_migrationsDone || !process.env.DATABASE_URL) return;
  _migrationsDone = true;

  const stmts = [
    "ALTER TABLE `property_search_requests` ADD COLUMN `publicListingSource` varchar(24) NOT NULL DEFAULT 'member'",
    "ALTER TABLE `property_search_requests` ADD COLUMN `publicListingConsent` int NOT NULL DEFAULT 0",
    "ALTER TABLE `property_search_requests` ADD COLUMN `publicListingConsentedAt` datetime NULL",
    "ALTER TABLE `property_search_requests` ADD COLUMN `publicListingConsentVersion` varchar(20) NULL",
    "ALTER TABLE `users` ADD COLUMN `sessionVersion` int NOT NULL DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS abuse_rate_limits (bucketKey char(64) PRIMARY KEY, hits int unsigned NOT NULL, expiresAt datetime NOT NULL, INDEX idx_abuse_rate_limits_expiry (expiresAt)) ENGINE=InnoDB",
    "ALTER TABLE `properties` ADD COLUMN `published` int NOT NULL DEFAULT 1",
    "ALTER TABLE `properties` ADD COLUMN `publishedAt` timestamp NULL",
    "ALTER TABLE `properties` ADD COLUMN `scheduledPublishAt` timestamp NULL AFTER `publishedAt`",
    "ALTER TABLE `properties` ADD COLUMN `scheduleCronTaskUid` varchar(65) NULL AFTER `scheduledPublishAt`",
    "ALTER TABLE `properties` ADD COLUMN `scheduledPublishNotify` int NOT NULL DEFAULT 1 AFTER `scheduleCronTaskUid`",
    "ALTER TABLE `properties` ADD COLUMN `scheduledPublishCreatedAt` timestamp NULL AFTER `scheduledPublishNotify`",
    "ALTER TABLE `properties` ADD INDEX `idx_properties_schedule_cron_task_uid` (`scheduleCronTaskUid`)",
    "UPDATE `properties` SET `publishedAt` = `createdAt` WHERE `published` = 1 AND `publishedAt` IS NULL",
    "ALTER TABLE `properties` ADD COLUMN `lineNotifiedAt` timestamp NULL",
    "ALTER TABLE `properties` ADD COLUMN `visibilityScope` varchar(20) NOT NULL DEFAULT 'public'",
    "ALTER TABLE `properties` ADD COLUMN `proposalTargetUserId` int NULL",
    "ALTER TABLE `properties` ADD COLUMN `proposalRequestId` int NULL",
    "ALTER TABLE `properties` ADD COLUMN `externalListingConsent` int NOT NULL DEFAULT 0",
    "ALTER TABLE `properties` ADD COLUMN `externalPriceVisible` int NOT NULL DEFAULT 0 AFTER `externalListingConsent`",
    "ALTER TABLE `properties` ADD COLUMN `externalListingConsentedAt` timestamp NULL",
    "ALTER TABLE `properties` ADD COLUMN `externalListingConsentVersion` varchar(20) NULL",
    "ALTER TABLE `properties` ADD COLUMN `socialIntroduction` text NULL AFTER `otherRestrictions`",
    "ALTER TABLE `registration_requests` ADD COLUMN `sourcePropertyId` int NULL",
    "ALTER TABLE `registration_requests` ADD COLUMN `sourceIntent` varchar(20) NULL",
    "ALTER TABLE `registration_requests` ADD INDEX `idx_registration_requests_source_property` (`sourcePropertyId`)",
    "ALTER TABLE `property_search_proposals` ADD COLUMN `viewedAt` datetime NULL",
    "ALTER TABLE `property_search_requests` ADD COLUMN `adminHidden` int NOT NULL DEFAULT 0",
    "ALTER TABLE `property_search_requests` ADD COLUMN `publishedAt` datetime NULL AFTER `status`",
    "UPDATE `property_search_requests` SET `publishedAt` = `createdAt` WHERE `status` <> 'draft' AND `publishedAt` IS NULL",
    "ALTER TABLE `property_search_requests` MODIFY COLUMN `status` enum('draft','active','negotiating','closed') NOT NULL DEFAULT 'active'",
    "ALTER TABLE `properties` MODIFY COLUMN `landArea` double NULL",
    "ALTER TABLE `users` ADD COLUMN `showCompany` int NOT NULL DEFAULT 1",
    "ALTER TABLE `users` ADD COLUMN `showPhone` int NOT NULL DEFAULT 1",
    "ALTER TABLE `users` ADD COLUMN `showFax` int NOT NULL DEFAULT 1",
    "ALTER TABLE `users` ADD COLUMN `showUrl` int NOT NULL DEFAULT 1",
    "ALTER TABLE `users` ADD COLUMN `businessCardBase64` longtext NULL",
    "ALTER TABLE `users` ADD COLUMN `termsAgreedVersion` varchar(20) NULL AFTER `termsAgreedAt`",
    "ALTER TABLE `users` ADD COLUMN `lastActiveAt` timestamp NULL AFTER `lastSignedIn`",
    "ALTER TABLE `users` ADD COLUMN `notificationPreferences` json NULL",
    "ALTER TABLE `users` ADD COLUMN `notifyAnnounce` int NOT NULL DEFAULT 1",
    "ALTER TABLE `users` ADD COLUMN `announcementExcluded` int NOT NULL DEFAULT 0",
    "ALTER TABLE `users` ADD COLUMN `announcementExclusionNote` text NULL",
    "ALTER TABLE `users` ADD COLUMN `notifyPropertySearch` int NOT NULL DEFAULT 1",
    "UPDATE `users` SET `notifyAnnounce` = 1 WHERE `notifyAnnounce` IS NULL",
    "ALTER TABLE `property_files` ADD COLUMN `visible` int NOT NULL DEFAULT 1",
    "ALTER TABLE `properties` ADD COLUMN `transactionFlow` text NULL",
    "ALTER TABLE `dm_read_status` ADD COLUMN `flagged` int NOT NULL DEFAULT 0",
    "ALTER TABLE `dm_read_status` ADD COLUMN `contactShared` int NOT NULL DEFAULT 0",
    "ALTER TABLE `users` ADD COLUMN `verified` int NOT NULL DEFAULT 0",
    "ALTER TABLE `users` ADD COLUMN `lineUserId` varchar(100) NULL",
    "ALTER TABLE `users` MODIFY COLUMN `role` ENUM('user','admin','management') NOT NULL DEFAULT 'user'",
    "ALTER TABLE `users` ADD COLUMN `resetToken` varchar(128) NULL",
    "ALTER TABLE `users` ADD COLUMN `resetTokenExpiresAt` timestamp NULL",
    "ALTER TABLE `users` ADD COLUMN `businessHours` varchar(255) NULL",
    "ALTER TABLE `users` ADD COLUMN `holidays` varchar(255) NULL",
    "ALTER TABLE `users` ADD COLUMN `bio` text NULL",
    "ALTER TABLE `properties` ADD COLUMN `viewCount` int NOT NULL DEFAULT 0",
    `CREATE TABLE IF NOT EXISTS \`property_view_events\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`propertyId\` int NOT NULL,
      \`viewedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY \`idx_property_view_events_property_viewed\` (\`propertyId\`, \`viewedAt\`),
      KEY \`idx_property_view_events_user_viewed\` (\`userId\`, \`viewedAt\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_document_events\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`propertyId\` int NOT NULL,
      \`generationCount\` int NOT NULL DEFAULT 1,
      \`firstGeneratedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`lastGeneratedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_property_document_events_property_user\` (\`propertyId\`, \`userId\`),
      KEY \`idx_property_document_events_property\` (\`propertyId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`public_page_events\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`visitorHash\` varchar(64) NOT NULL,
      \`eventType\` varchar(32) NOT NULL,
      \`propertyId\` int NULL,
      \`searchKeyword\` varchar(200) NULL,
      \`resultCount\` int NULL,
      \`referrerDomain\` varchar(255) NULL,
      \`deviceType\` varchar(10) NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY \`idx_public_page_events_created_type\` (\`createdAt\`, \`eventType\`),
      KEY \`idx_public_page_events_property_created\` (\`propertyId\`, \`createdAt\`),
      KEY \`idx_public_page_events_visitor_created\` (\`visitorHash\`, \`createdAt\`)
    )`,
    `INSERT IGNORE INTO \`property_document_events\`
      (\`userId\`, \`propertyId\`, \`generationCount\`, \`firstGeneratedAt\`, \`lastGeneratedAt\`)
      SELECT \`userId\`, \`propertyId\`, COUNT(*), MIN(\`createdAt\`), MAX(\`createdAt\`)
      FROM \`generated_documents\`
      GROUP BY \`userId\`, \`propertyId\``,
    "ALTER TABLE `property_view_events` ADD INDEX `idx_property_view_events_attention` (`viewedAt`, `propertyId`, `userId`)",
    "ALTER TABLE `favorites` ADD INDEX `idx_favorites_attention` (`createdAt`, `propertyId`, `userId`)",
    "ALTER TABLE `public_property_document_accesses` ADD COLUMN `source` varchar(32) NOT NULL DEFAULT 'unknown' AFTER `email`",
    "ALTER TABLE `public_property_document_accesses` ADD COLUMN `viewedAt` timestamp NULL AFTER `expiresAt`",
    "ALTER TABLE `public_property_document_accesses` ADD COLUMN `viewCount` int NOT NULL DEFAULT 0 AFTER `viewedAt`",
    `CREATE TABLE IF NOT EXISTS \`public_property_document_events\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`accessId\` int NOT NULL,
      \`eventType\` varchar(16) NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY \`idx_public_property_document_events_created_type\` (\`createdAt\`, \`eventType\`),
      KEY \`idx_public_property_document_events_access\` (\`accessId\`)
    )`,
    "ALTER TABLE `direct_messages` ADD INDEX `idx_direct_messages_attention` (`createdAt`, `propertyId`, `senderId`)",
    `CREATE TABLE IF NOT EXISTS \`dm_attachments\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`messageId\` int NOT NULL, \`uploaderId\` int NOT NULL,
      \`objectKey\` varchar(500) NOT NULL, \`fileName\` varchar(255) NOT NULL,
      \`mimeType\` varchar(64) NOT NULL, \`size\` int NOT NULL,
      \`expiresAt\` timestamp NOT NULL, \`deletedAt\` timestamp NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY \`idx_dm_attachments_message\` (\`messageId\`),
      KEY \`idx_dm_attachments_expiry\` (\`deletedAt\`, \`expiresAt\`),
      KEY \`idx_dm_attachments_uploader_created\` (\`uploaderId\`, \`createdAt\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`dm_message_reactions\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`messageId\` int NOT NULL,
      \`userId\` int NOT NULL,
      \`reaction\` enum('request','handle','thanks') NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_dm_message_reactions_message_user\` (\`messageId\`, \`userId\`),
      KEY \`idx_dm_message_reactions_user\` (\`userId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`external_file_shares\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`propertyId\` int NOT NULL,
      \`fileId\` int NOT NULL,
      \`fileIdsJson\` text NOT NULL,
      \`ownerId\` int NOT NULL,
      \`recipientEmail\` varchar(320) NULL,
      \`tokenHash\` varchar(64) NOT NULL,
      \`expiresAt\` timestamp NOT NULL,
      \`revokedAt\` timestamp NULL,
      \`viewCount\` int NOT NULL DEFAULT 0,
      \`lastViewedAt\` timestamp NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_external_file_shares_token\` (\`tokenHash\`),
      KEY \`idx_external_file_shares_owner_property\` (\`ownerId\`, \`propertyId\`),
      KEY \`idx_external_file_shares_file\` (\`fileId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`external_file_share_accesses\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`shareId\` int NOT NULL,
      \`email\` varchar(320) NOT NULL,
      \`accessTokenHash\` varchar(64) NOT NULL,
      \`expiresAt\` timestamp NOT NULL,
      \`acceptedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`lastAccessedAt\` timestamp NULL,
      \`accessCount\` int NOT NULL DEFAULT 0,
      UNIQUE KEY \`uq_external_file_share_access_token\` (\`accessTokenHash\`),
      KEY \`idx_external_file_share_access_share\` (\`shareId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`public_property_document_accesses\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`propertyId\` int NOT NULL,
      \`email\` varchar(320) NOT NULL,
      \`accessTokenHash\` varchar(64) NOT NULL,
      \`expiresAt\` timestamp NOT NULL,
      \`downloadedAt\` timestamp NULL,
      \`downloadCount\` int NOT NULL DEFAULT 0,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_public_property_document_access_token\` (\`accessTokenHash\`),
      KEY \`idx_public_property_document_property_created\` (\`propertyId\`, \`createdAt\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_reads\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`propertyId\` int NOT NULL,
      \`readAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_property_reads\` (\`userId\`, \`propertyId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`broadcast_logs\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`subject\` varchar(500) NOT NULL,
      \`message\` text NOT NULL,
      \`imageUrl\` varchar(500) NULL,
      \`audience\` varchar(32) NOT NULL DEFAULT 'all',
      \`emailSent\` int NOT NULL DEFAULT 0,
      \`emailTotal\` int NOT NULL DEFAULT 0,
      \`lineSent\` int NOT NULL DEFAULT 0,
      \`sentAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    "ALTER TABLE `broadcast_logs` ADD COLUMN `audience` varchar(32) NOT NULL DEFAULT 'all' AFTER `imageUrl`",
    `CREATE TABLE IF NOT EXISTS \`announcement_reads\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`broadcastLogId\` int NOT NULL,
      \`readAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_announcement_reads\` (\`userId\`, \`broadcastLogId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_search_need_logs\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`areas\` json NOT NULL,
      \`propertyTypes\` json NOT NULL,
      \`minPrice\` bigint NULL,
      \`maxPrice\` bigint NULL,
      \`minArea\` double NULL,
      \`maxArea\` double NULL,
      \`resultCount\` int NOT NULL DEFAULT 0,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY \`idx_property_search_need_logs_created\` (\`createdAt\`),
      KEY \`idx_property_search_need_logs_user\` (\`userId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_name_snapshots\` (
      \`propertyId\` int NOT NULL PRIMARY KEY,
      \`name\` varchar(255) NOT NULL,
      \`deletedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS \`search_logs\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`searchType\` varchar(10) NOT NULL,
      \`query\` varchar(500) NOT NULL,
      \`resultCount\` int NOT NULL DEFAULT 0,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS \`broadcast_schedules\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`subject\` varchar(500) NOT NULL,
      \`message\` text NOT NULL,
      \`lineMessage\` text NULL,
      \`imageUrl\` varchar(500) NULL,
      \`skipLine\` tinyint NOT NULL DEFAULT 0,
      \`skipEmail\` tinyint NOT NULL DEFAULT 0,
      \`scheduledAt\` datetime NOT NULL,
      \`status\` varchar(20) NOT NULL DEFAULT 'pending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_publish_scheduler_probes\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`adminUserId\` int NOT NULL,
      \`taskUid\` varchar(65) NOT NULL UNIQUE,
      \`scheduledAt\` datetime NOT NULL,
      \`status\` varchar(20) NOT NULL DEFAULT 'pending',
      \`executedAt\` datetime NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS \`dm_notification_batches\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`senderId\` int NOT NULL,
      \`receiverId\` int NOT NULL,
      \`propertyKey\` int NOT NULL DEFAULT 0,
      \`messages\` json NOT NULL,
      \`dueAt\` datetime NOT NULL,
      \`status\` varchar(20) NOT NULL DEFAULT 'pending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_dm_notification_batch\` (\`senderId\`, \`receiverId\`, \`propertyKey\`),
      KEY \`idx_dm_notification_due\` (\`status\`, \`dueAt\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`registration_requests\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`email\` varchar(320) NOT NULL,
      \`name\` varchar(255) NOT NULL,
      \`company\` varchar(255) NOT NULL,
      \`phone\` varchar(32) NULL,
      \`fax\` varchar(32) NULL,
      \`zipCode\` varchar(10) NULL,
      \`address\` text NULL,
      \`url\` varchar(500) NULL,
      \`license\` varchar(128) NULL,
      \`businessCardBase64\` longtext NOT NULL,
      \`businessCardMimeType\` varchar(64) NOT NULL DEFAULT 'image/jpeg',
      \`termsAgreedAt\` timestamp NULL,
      \`termsAgreedVersion\` varchar(20) NULL,
      \`status\` enum('pending','approved','rejected','completed') NOT NULL DEFAULT 'pending',
      \`reviewedBy\` int NULL,
      \`reviewedAt\` timestamp NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY \`idx_registration_requests_status_created\` (\`status\`, \`createdAt\`),
      KEY \`idx_registration_requests_email\` (\`email\`)
    )`,
    "ALTER TABLE `registration_requests` ADD COLUMN `termsAgreedAt` timestamp NULL AFTER `businessCardMimeType`",
    "ALTER TABLE `registration_requests` ADD COLUMN `termsAgreedVersion` varchar(20) NULL AFTER `termsAgreedAt`",
    `CREATE TABLE IF NOT EXISTS \`property_search_requests\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`userId\` int NOT NULL,
      \`title\` varchar(255) NOT NULL,
      \`areas\` json NOT NULL,
      \`propertyTypes\` json NOT NULL,
      \`minPrice\` bigint NULL,
      \`maxPrice\` bigint NULL,
      \`minArea\` double NULL,
      \`maxArea\` double NULL,
      \`purpose\` varchar(64) NULL,
      \`purchaseTiming\` varchar(128) NULL,
      \`conditions\` json NULL,
      \`notes\` text NULL,
      \`anonymous\` int NOT NULL DEFAULT 1,
      \`status\` enum('active','negotiating','closed') NOT NULL DEFAULT 'active',
      \`expiresAt\` datetime NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY \`idx_search_requests_status\` (\`status\`, \`expiresAt\`),
      KEY \`idx_search_requests_user\` (\`userId\`)
    )`,
    "ALTER TABLE `property_search_requests` ADD COLUMN `conditions` json NULL AFTER `purchaseTiming`",
    `CREATE TABLE IF NOT EXISTS \`property_search_proposals\` (
      \`id\` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`requestId\` int NOT NULL,
      \`userId\` int NOT NULL,
      \`propertyId\` int NULL,
      \`message\` text NOT NULL,
      \`status\` enum('proposed','accepted','declined') NOT NULL DEFAULT 'proposed',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY \`idx_search_proposals_request\` (\`requestId\`),
      KEY \`idx_search_proposals_user\` (\`userId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`weekly_property_search_deliveries\` (
      \`weekStart\` varchar(10) NOT NULL,
      \`userId\` int NOT NULL,
      \`status\` varchar(20) NOT NULL DEFAULT 'sending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`weekStart\`, \`userId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_search_publication_deliveries\` (
      \`requestId\` int NOT NULL PRIMARY KEY,
      \`recipientCount\` int NOT NULL DEFAULT 0,
      \`sentCount\` int NOT NULL DEFAULT 0,
      \`lineSentCount\` int NOT NULL DEFAULT 0,
      \`lineRecipientCount\` int NOT NULL DEFAULT 0,
      \`status\` varchar(20) NOT NULL DEFAULT 'sending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`completedAt\` timestamp NULL
    )`,
    `CREATE TABLE IF NOT EXISTS \`property_search_digest_deliveries\` (
      \`digestDate\` varchar(10) NOT NULL PRIMARY KEY,
      \`requestCount\` int NOT NULL DEFAULT 0,
      \`recipientCount\` int NOT NULL DEFAULT 0,
      \`sentCount\` int NOT NULL DEFAULT 0,
      \`status\` varchar(20) NOT NULL DEFAULT 'sending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`completedAt\` timestamp NULL
    )`,
    `CREATE TABLE IF NOT EXISTS \`weekly_property_digests\` (
      \`weekStart\` varchar(10) NOT NULL PRIMARY KEY,
      \`payload\` json NOT NULL,
      \`propertyCount\` int NOT NULL DEFAULT 0,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS \`weekly_property_digest_deliveries\` (
      \`weekStart\` varchar(10) NOT NULL,
      \`userId\` int NOT NULL,
      \`status\` varchar(20) NOT NULL DEFAULT 'sending',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`sentAt\` timestamp NULL,
      PRIMARY KEY (\`weekStart\`, \`userId\`),
      KEY \`idx_weekly_property_digest_status\` (\`weekStart\`, \`status\`)
    )`,
    "ALTER TABLE `activity_logs` ADD COLUMN `deviceType` varchar(10) NULL",
    `INSERT INTO activity_logs (userId, action, detail, deviceType, createdAt)
      SELECT
        dm.senderId,
        'property_mark_sold',
        CONCAT(
          '物件「', p.name, '」（PF-', p.id,
          '）を成約済みに変更（過去ログ補完：DM #', dm.id, '）'
        ),
        NULL,
        dm.createdAt
      FROM direct_messages dm
      INNER JOIN properties p ON p.id = dm.propertyId
      WHERE dm.id IN (926, 1003)
        AND dm.content LIKE '%成約となりました%'
        AND NOT EXISTS (
          SELECT 1
          FROM activity_logs existing
          WHERE existing.action = 'property_mark_sold'
            AND existing.detail LIKE CONCAT('%DM #', dm.id, '%')
        )`,
    "ALTER TABLE `properties` ADD COLUMN `dealPrice` bigint NULL",
    "ALTER TABLE `properties` ADD COLUMN `ownerDeletedAt` timestamp NULL",
    "ALTER TABLE `properties` ADD COLUMN `soldAt` timestamp NULL",
    `UPDATE properties p SET soldAt = COALESCE(
      (SELECT MAX(a.createdAt) FROM activity_logs a
       WHERE a.action = 'property_mark_sold'
       AND a.detail LIKE CONCAT('%（PF-', p.id, '）%')),
      '2026-10-27 15:00:00')
      WHERE p.status = 'sold' AND p.soldAt IS NULL`,
    "ALTER TABLE `users` MODIFY COLUMN `status` ENUM('pending','active','suspended') NOT NULL DEFAULT 'active'",
    "UPDATE `users` SET `status` = 'active' WHERE `status` = 'pending'",
  ];

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL);
    for (const stmt of stmts) {
      try {
        await conn.execute(stmt);
        console.log("[migration] OK:", stmt.split(" ").slice(0, 6).join(" "));
      } catch (e: any) {
        if (e.errno !== 1060 && e.errno !== 1061) {
          // 1060 = Duplicate column name, 1061 = Duplicate key name
          console.warn("[migration] Warning:", e.message);
        }
      }
    }
    const { publishExistingRecruitmentsOnce } = await import("./_core/existingRecruitmentRollout");
    const rollout = await publishExistingRecruitmentsOnce(conn);
    if (rollout.applied) console.log(`[migration] Existing recruitment publication rollout: updated=${rollout.updated}`);
    const { extendRecruitmentsOnce } = await import("./_core/recruitmentExpiryRollout");
    const extension = await extendRecruitmentsOnce(conn);
    if (extension.applied) console.log(`[migration] Recruitment expiry extension: updated=${extension.updated}`);
    await conn.execute(`CREATE TABLE IF NOT EXISTS recruitment_expiry_notices (requestId int NOT NULL, expiresAt datetime NOT NULL, status varchar(16) NOT NULL, attemptedAt datetime NOT NULL, PRIMARY KEY(requestId, expiresAt)) ENGINE=InnoDB`);
    console.log("[migration] Startup migrations completed");
  } catch (e: any) {
    console.error("[migration] Connection failed:", e.message);
  } finally {
    await conn?.end();
  }
}

// ---- Users ----

export async function createUser(user: InsertUser) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  try {
    await db.insert(users).values(user);
  } catch (err: any) {
    // MySQLのユニーク制約違反（ER_DUP_ENTRY）
    if (
      err?.code === "ER_DUP_ENTRY" ||
      err?.message?.includes("Duplicate entry")
    ) {
      throw new Error("このメールアドレスは既に登録されています");
    }
    throw err;
  }
  return getUserByEmail(user.email!);
}

export async function createRegistrationRequest(
  request: typeof registrationRequests.$inferInsert
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [result] = await db.insert(registrationRequests).values(request);
  return result.insertId;
}

export async function listRegistrationRequests() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(registrationRequests)
    .where(eq(registrationRequests.status, "pending"))
    .orderBy(desc(registrationRequests.createdAt));
}

export async function getRegistrationRequest(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const [request] = await db
    .select()
    .from(registrationRequests)
    .where(eq(registrationRequests.id, id))
    .limit(1);
  return request;
}

/** Lock the request so automatic/manual approval cannot create or email two accounts. */
export async function completeRegistrationAccount(id: number, credentials: {openId:string;passwordHash:string}, reviewedBy?:number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async tx => {
    const [request] = await tx.select().from(registrationRequests).where(eq(registrationRequests.id,id)).limit(1).for("update");
    if (!request || request.status !== "pending" || !request.businessCardBase64?.trim()) return null;
    const [existing] = await tx.select({id:users.id}).from(users).where(eq(users.email,request.email)).limit(1);
    if (existing) return null;
    const [created] = await tx.insert(users).values({
      ...credentials,email:request.email,name:request.name,company:request.company,
      phone:request.phone,fax:request.fax,zipCode:request.zipCode,address:request.address,url:request.url,license:request.license,
      businessCardBase64:request.businessCardBase64,loginMethod:"proxy",role:"user",status:"active",verified:1,
      termsAgreedAt:request.termsAgreedAt,termsAgreedVersion:request.termsAgreedVersion,
    });
    await tx.update(registrationRequests).set({status:"completed",reviewedAt:new Date(),reviewedBy:reviewedBy??null}).where(eq(registrationRequests.id,id));
    return {userId:created.insertId,request};
  });
}

export async function getApprovedRegistrationRequestByEmail(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const [request] = await db
    .select()
    .from(registrationRequests)
    .where(
      and(
        eq(registrationRequests.email, email),
        eq(registrationRequests.status, "approved")
      )
    )
    .orderBy(desc(registrationRequests.reviewedAt))
    .limit(1);
  return request;
}

export async function updateRegistrationRequestStatus(
  id: number,
  status: "approved" | "rejected" | "completed",
  reviewedBy?: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(registrationRequests)
    .set({
      status,
      ...(reviewedBy ? { reviewedBy, reviewedAt: new Date() } : {}),
    })
    .where(eq(registrationRequests.id, id));
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return result[0] ?? undefined;
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result[0] ?? undefined;
}

export async function upsertUser(data: {
  openId: string;
  name?: string | null;
  email?: string | null;
  loginMethod?: string | null;
  lastSignedIn?: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getUserByOpenId(data.openId);
  if (existing) {
    await db
      .update(users)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.loginMethod !== undefined
          ? { loginMethod: data.loginMethod }
          : {}),
        ...(data.lastSignedIn !== undefined
          ? { lastSignedIn: data.lastSignedIn }
          : {}),
      })
      .where(eq(users.openId, data.openId));
    return;
  }
  await db.insert(users).values({
    openId: data.openId,
    email: data.email || `${data.openId}@oauth.local`,
    passwordHash: "",
    name: data.name ?? null,
    loginMethod: data.loginMethod ?? null,
    lastSignedIn: data.lastSignedIn ?? new Date(),
  });
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0] ?? undefined;
}

export async function updateLastSignedIn(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ lastSignedIn: new Date(), lastActiveAt: new Date() })
    .where(eq(users.id, id));
}

export async function updateLastActiveAt(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ lastActiveAt: new Date() })
    .where(eq(users.id, id));
}

export async function countUsers() {
  const db = await getDb();
  if (!db) return 0;
  const result = await db.select({ id: users.id }).from(users).limit(1);
  return result.length;
}

export async function listPendingUsers() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(users)
    .where(eq(users.status, "pending"))
    .orderBy(desc(users.createdAt));
}

export async function listActiveUsers() {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      company: users.company,
      phone: users.phone,
      license: users.license,
      role: users.role,
      plan: users.plan,
      status: users.status,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
      lastActiveAt: users.lastActiveAt,
      loginMethod: users.loginMethod,
      termsAgreedAt: users.termsAgreedAt,
      hasBusinessCard: sql<number>`CASE WHEN ${users.businessCardBase64} IS NOT NULL THEN 1 ELSE 0 END`,
      verified: users.verified,
      notifyAnnounce: users.notifyAnnounce,
      announcementExcluded: users.announcementExcluded,
      announcementExclusionNote: users.announcementExclusionNote,
    })
    .from(users)
    .where(sql`${users.status} != 'pending'`)
    .orderBy(desc(users.createdAt));

  // Historical activity logs may be newer than users.lastActiveAt because the
  // latter used to be updated at most once per day. Reflect the latest known
  // activity immediately without requiring a one-off data migration.
  const latestLoggedActivities = await db
    .select({
      userId: activityLogs.userId,
      lastLoggedAt: sql<Date | null>`MAX(${activityLogs.createdAt})`,
    })
    .from(activityLogs)
    .groupBy(activityLogs.userId);
  const latestLoggedAtByUser = new Map(
    latestLoggedActivities.map(entry => [
      entry.userId,
      entry.lastLoggedAt ? new Date(entry.lastLoggedAt) : null,
    ])
  );

  return result.map(user => {
    const lastLoggedAt = latestLoggedAtByUser.get(user.id);
    if (!lastLoggedAt || (user.lastActiveAt && user.lastActiveAt >= lastLoggedAt)) {
      return user;
    }
    return { ...user, lastActiveAt: lastLoggedAt };
  });
}

export async function listMissedBroadcastUsers() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      company: users.company,
      notifyAnnounce: users.notifyAnnounce,
    })
    .from(users)
    .where(
      and(
        eq(users.status, "active"),
        or(isNull(users.notifyAnnounce), ne(users.notifyAnnounce, 1))
      )
    );
}

export async function updateUserStatus(
  id: number,
  status: "active" | "suspended"
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(users).set({ status, ...(status === "suspended" ? { sessionVersion: sql`${users.sessionVersion} + 1`, resetToken: null, resetTokenExpiresAt: null } : {}) }).where(eq(users.id, id));
}

export async function setUserAnnouncementExclusion(
  id: number,
  excluded: boolean,
  note: string | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(users).set({
    announcementExcluded: excluded ? 1 : 0,
    announcementExclusionNote: excluded ? note : null,
  }).where(eq(users.id, id));
}

export async function updateUserPlan(
  id: number,
  plan: "standard" | "gold" | "platinum"
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(users).set({ plan }).where(eq(users.id, id));
}

export async function deleteUser(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(users).where(eq(users.id, id));
}

export async function getAdminStats() {
  const db = await getDb();
  if (!db) return { activeUsers: 0, pendingUsers: 0, totalProperties: 0 };
  const [activeResult] = await db
    .select({ c: count() })
    .from(users)
    .where(and(eq(users.status, "active"), eq(users.announcementExcluded, 0)));
  const [pendingResult] = await db
    .select({ c: count() })
    .from(users)
    .where(eq(users.status, "pending"));
  const [propResult] = await db
    .select({ c: count() })
    .from(properties)
    .where(eq(properties.deleted, 0));
  return {
    activeUsers: activeResult.c,
    pendingUsers: pendingResult.c,
    totalProperties: propResult.c,
  };
}

/** 管理画面向けのPhase 0利用実態。ユーザー別集計を含む。 */
export async function getUsageAnalytics() {
  const db = await getDb();
  if (!db) {
    return {
      active: { days7: 0, days30: 0, days90: 0 },
      inactive: { days7: 0, days14: 0, days30: 0 },
      weekdays: [],
      features: [],
      ownerComparison: [],
      users: [],
      generatedAt: new Date(),
    };
  }

  const [activeResult, weekdayResult, featureResult, comparisonResult, userResult] =
    await Promise.all([
      db.execute(sql`
        SELECT
          SUM(lastActivityAt >= DATE_SUB(NOW(), INTERVAL 7 DAY)) AS days7,
          SUM(lastActivityAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS days30,
          SUM(lastActivityAt >= DATE_SUB(NOW(), INTERVAL 90 DAY)) AS days90,
          SUM(lastActivityAt IS NULL OR lastActivityAt < DATE_SUB(NOW(), INTERVAL 7 DAY)) AS inactive7,
          SUM(lastActivityAt IS NULL OR lastActivityAt < DATE_SUB(NOW(), INTERVAL 14 DAY)) AS inactive14,
          SUM(lastActivityAt IS NULL OR lastActivityAt < DATE_SUB(NOW(), INTERVAL 30 DAY)) AS inactive30
        FROM (
          SELECT u.id,
            CASE
              WHEN u.lastActiveAt IS NULL THEN logs.lastLoggedAt
              WHEN logs.lastLoggedAt IS NULL THEN u.lastActiveAt
              ELSE GREATEST(u.lastActiveAt, logs.lastLoggedAt)
            END AS lastActivityAt
          FROM users u
          LEFT JOIN (
            SELECT userId, MAX(createdAt) AS lastLoggedAt
            FROM activity_logs GROUP BY userId
          ) logs ON logs.userId = u.id
          WHERE u.role = 'user' AND u.status = 'active'
        ) active_users
      `),
      db.execute(sql`
        SELECT WEEKDAY(a.createdAt) AS weekday, COUNT(*) AS events,
          COUNT(DISTINCT a.userId) AS users
        FROM activity_logs a
        INNER JOIN users u ON u.id = a.userId
        WHERE u.role = 'user' AND u.status = 'active'
          AND a.createdAt >= DATE_SUB(NOW(), INTERVAL 90 DAY)
          AND a.action NOT LIKE 'admin_%' AND a.action NOT IN ('login_error')
        GROUP BY WEEKDAY(a.createdAt) ORDER BY weekday
      `),
      db.execute(sql`
        SELECT feature, periodDays, COUNT(*) AS events,
          COUNT(DISTINCT userId) AS users
        FROM (
          SELECT 'property_view' feature, userId, viewedAt occurredAt FROM property_view_events
          UNION ALL SELECT 'favorite', userId, createdAt FROM favorites
          UNION ALL SELECT 'inquiry_dm', senderId, createdAt FROM direct_messages
          UNION ALL SELECT 'document', userId, createdAt FROM generated_documents
          UNION ALL SELECT 'search', userId, createdAt FROM search_logs
          UNION ALL SELECT 'property_request', userId, createdAt FROM property_search_requests
          UNION ALL SELECT 'property_create', userId, createdAt FROM properties
        ) e
        CROSS JOIN (SELECT 7 periodDays UNION ALL SELECT 30 UNION ALL SELECT 90) periods
        INNER JOIN users u ON u.id = e.userId
        WHERE u.role = 'user' AND u.status = 'active'
          AND e.occurredAt >= DATE_SUB(NOW(), INTERVAL periods.periodDays DAY)
        GROUP BY feature, periodDays
      `),
      db.execute(sql`
        SELECT IF(EXISTS(SELECT 1 FROM properties p WHERE p.userId = u.id), 'owner', 'nonOwner') segment,
          COUNT(*) AS total,
          SUM(effectiveLastActiveAt >= DATE_SUB(NOW(), INTERVAL 7 DAY)) AS active7,
          SUM(effectiveLastActiveAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS active30,
          SUM(effectiveLastActiveAt >= DATE_SUB(NOW(), INTERVAL 90 DAY)) AS active90
        FROM (
          SELECT source.id,
            CASE
              WHEN source.lastActiveAt IS NULL THEN logs.lastLoggedAt
              WHEN logs.lastLoggedAt IS NULL THEN source.lastActiveAt
              ELSE GREATEST(source.lastActiveAt, logs.lastLoggedAt)
            END AS effectiveLastActiveAt
          FROM users source
          LEFT JOIN (
            SELECT userId, MAX(createdAt) AS lastLoggedAt
            FROM activity_logs GROUP BY userId
          ) logs ON logs.userId = source.id
          WHERE source.role = 'user' AND source.status = 'active'
        ) u
        GROUP BY segment
      `),
      db.execute(sql`
        SELECT u.id, u.name, u.company, u.email,
          CASE
            WHEN u.lastActiveAt IS NULL THEN logs.lastLoggedAt
            WHEN logs.lastLoggedAt IS NULL THEN u.lastActiveAt
            ELSE GREATEST(u.lastActiveAt, logs.lastLoggedAt)
          END AS lastActiveAt,
          IF(EXISTS(SELECT 1 FROM properties p WHERE p.userId = u.id), 1, 0) AS hasProperty,
          (SELECT COUNT(*) FROM property_view_events v WHERE v.userId = u.id AND v.viewedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS views30,
          (SELECT COUNT(*) FROM favorites f WHERE f.userId = u.id AND f.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS favorites30,
          (SELECT COUNT(*) FROM direct_messages dm WHERE dm.senderId = u.id AND dm.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS messages30,
          (SELECT COUNT(*) FROM generated_documents d WHERE d.userId = u.id AND d.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS documents30,
          (SELECT COUNT(*) FROM search_logs s WHERE s.userId = u.id AND s.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS searches30,
          (SELECT COUNT(*) FROM property_search_requests r WHERE r.userId = u.id AND r.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS requests30,
          (SELECT COUNT(*) FROM properties p WHERE p.userId = u.id AND p.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS properties30
        FROM users u
        LEFT JOIN (
          SELECT userId, MAX(createdAt) AS lastLoggedAt
          FROM activity_logs GROUP BY userId
        ) logs ON logs.userId = u.id
        WHERE u.role = 'user' AND u.status = 'active'
        ORDER BY lastActiveAt IS NULL, lastActiveAt DESC, u.id DESC
      `),
    ]);

  const rows = (result: any) => (result?.[0] ?? []) as any[];
  const summary = rows(activeResult)[0] ?? {};
  const totalUsers = rows(comparisonResult).reduce(
    (sum, row) => sum + Number(row.total ?? 0),
    0
  );
  const labels: Record<string, string> = {
    property_view: "物件閲覧",
    favorite: "現在のお気に入り登録",
    inquiry_dm: "問い合わせ・DM",
    document: "現在保存中の紹介資料",
    search: "物件検索",
    property_request: "物件募集",
    property_create: "物件登録",
    interested_list: "興味者リスト",
  };
  const featureRows = new Map(
    rows(featureResult).map(row => [
      `${String(row.feature)}:${Number(row.periodDays)}`,
      row,
    ])
  );

  return {
    active: {
      days7: Number(summary.days7 ?? 0),
      days30: Number(summary.days30 ?? 0),
      days90: Number(summary.days90 ?? 0),
    },
    inactive: {
      days7: Number(summary.inactive7 ?? 0),
      days14: Number(summary.inactive14 ?? 0),
      days30: Number(summary.inactive30 ?? 0),
    },
    weekdays: rows(weekdayResult).map(row => ({
      weekday: Number(row.weekday),
      events: Number(row.events),
      users: Number(row.users),
    })),
    features: Object.entries(labels).flatMap(([feature, label]) =>
      [7, 30, 90].map(periodDays => {
        const row = featureRows.get(`${feature}:${periodDays}`) as any;
        const featureUsers = Number(row?.users ?? 0);
        return {
          feature,
          label,
          periodDays,
          events: Number(row?.events ?? 0),
          users: featureUsers,
          rate: totalUsers
            ? Math.round((featureUsers * 1000) / totalUsers) / 10
            : 0,
          measurable: feature !== "interested_list",
        };
      })
    ),
    ownerComparison: rows(comparisonResult).map(row => ({
      segment: String(row.segment),
      total: Number(row.total ?? 0),
      active7: Number(row.active7 ?? 0),
      active30: Number(row.active30 ?? 0),
      active90: Number(row.active90 ?? 0),
    })),
    users: rows(userResult).map(row => ({
      id: Number(row.id),
      name: row.name ? String(row.name) : null,
      company: row.company ? String(row.company) : null,
      email: String(row.email),
      lastActiveAt: row.lastActiveAt ? new Date(row.lastActiveAt) : null,
      hasProperty: Boolean(row.hasProperty),
      views30: Number(row.views30 ?? 0),
      favorites30: Number(row.favorites30 ?? 0),
      messages30: Number(row.messages30 ?? 0),
      documents30: Number(row.documents30 ?? 0),
      searches30: Number(row.searches30 ?? 0),
      requests30: Number(row.requests30 ?? 0),
      properties30: Number(row.properties30 ?? 0),
    })),
    generatedAt: new Date(),
  };
}

/** 管理画面向けのプロダクト利用分析。個人情報を返さず、集計値だけを返す。 */
export async function getPlatformAnalytics() {
  const db = await getDb();
  if (!db) {
    return {
      growth: [],
      propertyTypes: [],
      priceInterest: [],
      marketByType: [],
      marketByArea: [],
      marketByPrice: [],
      marketSegments: [],
      engagement: {
        total: 0,
        active: 0,
        power: 0,
        regular: 0,
        light: 0,
        dormant: 0,
      },
      funnel: { viewed: 0, documented: 0, messaged: 0 },
      today: {
        activeCompanies: 0,
        viewingCompanies: 0,
        inquiryCompanies: 0,
        listingCompanies: 0,
        firstUsers: 0,
        returningUsers: 0,
        topThreeShare: 0,
      },
      dailyTrend: [],
      features: [],
      generatedAt: new Date(),
    };
  }

  const [
    growthResult,
    typeResult,
    priceResult,
    activityResult,
    featureResult,
    funnelResult,
    totalResult,
    marketByTypeResult,
    marketByAreaResult,
    marketByPriceResult,
    marketSegmentsResult,
    uniqueInquiryByTypeResult,
    uniqueInquiryByAreaResult,
    uniqueInquiryByPriceResult,
    uniqueInquiryBySegmentResult,
    uniqueViewerByTypeResult,
    uniqueViewerByAreaResult,
    uniqueViewerByPriceResult,
    uniqueViewerBySegmentResult,
    todayResult,
    dailyTrendResult,
  ] = await Promise.all([
    db.execute(sql`
        SELECT month,
          SUM(newUsers) AS newUsers,
          SUM(newProperties) AS newProperties
        FROM (
          SELECT DATE_FORMAT(createdAt, '%Y-%m') AS month, COUNT(*) AS newUsers, 0 AS newProperties
          FROM users
          WHERE role = 'user' AND createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 11 MONTH)
          GROUP BY DATE_FORMAT(createdAt, '%Y-%m')
          UNION ALL
          SELECT DATE_FORMAT(createdAt, '%Y-%m') AS month, 0 AS newUsers, COUNT(*) AS newProperties
          FROM properties
          WHERE createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 11 MONTH)
          GROUP BY DATE_FORMAT(createdAt, '%Y-%m')
        ) growth
        GROUP BY month ORDER BY month
      `),
    db.execute(sql`
        SELECT type AS name, COUNT(*) AS count,
          ROUND(AVG(price)) AS averagePrice
        FROM properties
        WHERE deleted = 0
        GROUP BY type ORDER BY count DESC
      `),
    db.execute(sql`
        SELECT bucket AS label, sortOrder,
          COUNT(*) AS properties,
          SUM(viewCount) AS views,
          SUM(favoriteCount) AS favorites
        FROM (
          SELECT p.id AS propertyId,
            CASE
              WHEN p.price IS NULL THEN '価格未設定'
              WHEN p.price < 30000000 THEN '3,000万円未満'
              WHEN p.price < 50000000 THEN '3,000〜5,000万円'
              WHEN p.price < 100000000 THEN '5,000万〜1億円'
              WHEN p.price < 300000000 THEN '1億〜3億円'
              WHEN p.price < 500000000 THEN '3億〜5億円'
              WHEN p.price < 700000000 THEN '5億〜7億円'
              WHEN p.price < 1000000000 THEN '7億〜10億円'
              WHEN p.price < 2000000000 THEN '10億〜20億円'
              WHEN p.price < 5000000000 THEN '20億〜50億円'
              ELSE '50億円以上'
            END AS bucket,
            CASE WHEN p.price IS NULL THEN 11 WHEN p.price < 30000000 THEN 1
              WHEN p.price < 50000000 THEN 2 WHEN p.price < 100000000 THEN 3
              WHEN p.price < 300000000 THEN 4 WHEN p.price < 500000000 THEN 5
              WHEN p.price < 700000000 THEN 6 WHEN p.price < 1000000000 THEN 7
              WHEN p.price < 2000000000 THEN 8 WHEN p.price < 5000000000 THEN 9 ELSE 10 END AS sortOrder,
            COALESCE(v.viewCount, 0) AS viewCount,
            COALESCE(f.favoriteCount, 0) AS favoriteCount
          FROM properties p
          LEFT JOIN (
            SELECT propertyId, COUNT(*) AS viewCount
            FROM property_view_events GROUP BY propertyId
          ) v ON v.propertyId = p.id
          LEFT JOIN (
            SELECT propertyId, COUNT(*) AS favoriteCount
            FROM favorites GROUP BY propertyId
          ) f ON f.propertyId = p.id
          WHERE p.deleted = 0
        ) interest
        GROUP BY bucket, sortOrder ORDER BY sortOrder
      `),
    db.execute(sql`
        SELECT a.userId, COUNT(*) AS events
        FROM activity_logs a
        INNER JOIN users u ON u.id = a.userId
        WHERE a.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
          AND u.role = 'user' AND u.status = 'active'
        GROUP BY a.userId
      `),
    db.execute(sql`
        SELECT a.action, COUNT(*) AS count, COUNT(DISTINCT a.userId) AS users
        FROM activity_logs a
        INNER JOIN users u ON u.id = a.userId
        WHERE a.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
          AND u.role = 'user' AND u.status = 'active'
          AND a.action NOT LIKE 'admin_%' AND a.action NOT IN ('login_error')
        GROUP BY a.action ORDER BY count DESC LIMIT 12
      `),
    db.execute(sql`
        WITH viewed AS (
          SELECT u.id AS userId, v.propertyId, MIN(v.viewedAt) AS viewedAt
          FROM users u
          INNER JOIN property_view_events v ON v.userId = u.id
            AND v.viewedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
          INNER JOIN properties viewed_property ON viewed_property.id = v.propertyId
          WHERE u.role = 'user' AND u.status = 'active'
            AND viewed_property.deleted = 0
            AND v.userId != viewed_property.userId
          GROUP BY u.id, v.propertyId
        ), outcomes AS (
          SELECT v.userId, v.propertyId, v.viewedAt,
            (SELECT MIN(d.createdAt) FROM generated_documents d
              WHERE d.userId = v.userId AND d.propertyId = v.propertyId
                AND v.viewedAt IS NOT NULL
                AND d.createdAt >= v.viewedAt) AS documentedAt,
            (SELECT MIN(dm.createdAt) FROM direct_messages dm
              WHERE dm.senderId = v.userId AND dm.propertyId = v.propertyId
                AND v.viewedAt IS NOT NULL
                AND dm.createdAt >= v.viewedAt) AS messagedAt
          FROM viewed v
        )
        SELECT COUNT(DISTINCT userId) AS viewed,
          COUNT(DISTINCT CASE WHEN documentedAt IS NOT NULL THEN userId END) AS documented,
          COUNT(DISTINCT CASE WHEN messagedAt IS NOT NULL THEN userId END) AS messaged
        FROM outcomes
      `),
    db.execute(
      sql`SELECT COUNT(*) AS total FROM users WHERE role = 'user' AND status = 'active'`
    ),
    db.execute(sql`
      SELECT p.type AS label,
        COUNT(*) AS properties,
        SUM(COALESCE(v.totalViews, 0)) AS views,
        SUM(COALESCE(v.uniqueViewers, 0)) AS uniqueViewers,
        SUM(COALESCE(i.inquiries, 0)) AS inquiries
      FROM properties p
      LEFT JOIN (
        SELECT propertyId, COUNT(*) AS totalViews, COUNT(DISTINCT userId) AS uniqueViewers
        FROM property_view_events GROUP BY propertyId
      ) v ON v.propertyId = p.id
      LEFT JOIN (
        SELECT dm.propertyId, COUNT(DISTINCT dm.senderId) AS inquiries
        FROM direct_messages dm
        INNER JOIN properties owner_property ON owner_property.id = dm.propertyId
        WHERE dm.propertyId IS NOT NULL AND dm.senderId != owner_property.userId
        GROUP BY dm.propertyId
      ) i ON i.propertyId = p.id
      WHERE p.deleted = 0
      GROUP BY p.type
      ORDER BY inquiries DESC, uniqueViewers DESC, properties DESC
    `),
    db.execute(sql`
      SELECT
        COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS label,
        COUNT(*) AS properties,
        SUM(COALESCE(v.totalViews, 0)) AS views,
        SUM(COALESCE(v.uniqueViewers, 0)) AS uniqueViewers,
        SUM(COALESCE(i.inquiries, 0)) AS inquiries
      FROM properties p
      LEFT JOIN (
        SELECT propertyId, COUNT(*) AS totalViews, COUNT(DISTINCT userId) AS uniqueViewers
        FROM property_view_events GROUP BY propertyId
      ) v ON v.propertyId = p.id
      LEFT JOIN (
        SELECT dm.propertyId, COUNT(DISTINCT dm.senderId) AS inquiries
        FROM direct_messages dm
        INNER JOIN properties owner_property ON owner_property.id = dm.propertyId
        WHERE dm.propertyId IS NOT NULL AND dm.senderId != owner_property.userId
        GROUP BY dm.propertyId
      ) i ON i.propertyId = p.id
      WHERE p.deleted = 0
      GROUP BY label
      ORDER BY properties DESC, inquiries DESC, uniqueViewers DESC
    `),
    db.execute(sql`
      SELECT priceBucket.label,
        COUNT(*) AS properties,
        SUM(priceBucket.totalViews) AS views,
        SUM(priceBucket.uniqueViewers) AS uniqueViewers,
        SUM(priceBucket.inquiries) AS inquiries
      FROM (
        SELECT p.id,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS label,
          CASE WHEN p.price IS NULL THEN 11 WHEN p.price < 30000000 THEN 1
            WHEN p.price < 50000000 THEN 2 WHEN p.price < 100000000 THEN 3
            WHEN p.price < 300000000 THEN 4 WHEN p.price < 500000000 THEN 5
            WHEN p.price < 700000000 THEN 6 WHEN p.price < 1000000000 THEN 7
            WHEN p.price < 2000000000 THEN 8 WHEN p.price < 5000000000 THEN 9 ELSE 10 END AS sortOrder,
          COALESCE(v.totalViews, 0) AS totalViews,
          COALESCE(v.uniqueViewers, 0) AS uniqueViewers,
          COALESCE(i.inquiries, 0) AS inquiries
        FROM properties p
        LEFT JOIN (
          SELECT propertyId, COUNT(*) AS totalViews, COUNT(DISTINCT userId) AS uniqueViewers
          FROM property_view_events GROUP BY propertyId
        ) v ON v.propertyId = p.id
        LEFT JOIN (
          SELECT dm.propertyId, COUNT(DISTINCT dm.senderId) AS inquiries
          FROM direct_messages dm
          INNER JOIN properties owner_property ON owner_property.id = dm.propertyId
          WHERE dm.propertyId IS NOT NULL AND dm.senderId != owner_property.userId
          GROUP BY dm.propertyId
        ) i ON i.propertyId = p.id
        WHERE p.deleted = 0
      ) priceBucket
      GROUP BY priceBucket.label, priceBucket.sortOrder
      ORDER BY priceBucket.sortOrder
    `),
    db.execute(sql`
      SELECT segment.area, segment.type, segment.priceLabel,
        COUNT(*) AS properties,
        SUM(segment.inquiries) AS inquiries
      FROM (
        SELECT p.id,
          COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS area,
          p.type,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS priceLabel,
          CASE WHEN p.price IS NULL THEN 11 WHEN p.price < 30000000 THEN 1
            WHEN p.price < 50000000 THEN 2 WHEN p.price < 100000000 THEN 3
            WHEN p.price < 300000000 THEN 4 WHEN p.price < 500000000 THEN 5
            WHEN p.price < 700000000 THEN 6 WHEN p.price < 1000000000 THEN 7
            WHEN p.price < 2000000000 THEN 8 WHEN p.price < 5000000000 THEN 9 ELSE 10 END AS priceSort,
          COALESCE(i.inquiries, 0) AS inquiries
        FROM properties p
        LEFT JOIN (
          SELECT dm.propertyId, COUNT(DISTINCT dm.senderId) AS inquiries
          FROM direct_messages dm
          INNER JOIN properties owner_property ON owner_property.id = dm.propertyId
          WHERE dm.propertyId IS NOT NULL AND dm.senderId != owner_property.userId
          GROUP BY dm.propertyId
        ) i ON i.propertyId = p.id
        WHERE p.deleted = 0
      ) segment
      GROUP BY segment.area, segment.type, segment.priceLabel, segment.priceSort
      ORDER BY inquiries DESC, properties DESC, segment.area, segment.type, segment.priceSort
    `),
    db.execute(sql`
      SELECT p.type AS label, COUNT(DISTINCT dm.senderId) AS inquiries
      FROM direct_messages dm
      INNER JOIN properties p ON p.id = dm.propertyId
      WHERE dm.propertyId IS NOT NULL AND dm.senderId != p.userId AND p.deleted = 0
      GROUP BY p.type
    `),
    db.execute(sql`
      SELECT COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS label,
        COUNT(DISTINCT dm.senderId) AS inquiries
      FROM direct_messages dm
      INNER JOIN properties p ON p.id = dm.propertyId
      WHERE dm.propertyId IS NOT NULL AND dm.senderId != p.userId AND p.deleted = 0
      GROUP BY label
    `),
    db.execute(sql`
      SELECT priceInquiry.label, COUNT(DISTINCT priceInquiry.senderId) AS inquiries
      FROM (
        SELECT dm.senderId,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS label
        FROM direct_messages dm
        INNER JOIN properties p ON p.id = dm.propertyId
        WHERE dm.propertyId IS NOT NULL AND dm.senderId != p.userId AND p.deleted = 0
      ) priceInquiry
      GROUP BY priceInquiry.label
    `),
    db.execute(sql`
      SELECT segmentInquiry.area, segmentInquiry.type, segmentInquiry.priceLabel,
        COUNT(DISTINCT segmentInquiry.senderId) AS inquiries
      FROM (
        SELECT dm.senderId,
          COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS area,
          p.type,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS priceLabel
        FROM direct_messages dm
        INNER JOIN properties p ON p.id = dm.propertyId
        WHERE dm.propertyId IS NOT NULL AND dm.senderId != p.userId AND p.deleted = 0
      ) segmentInquiry
      GROUP BY segmentInquiry.area, segmentInquiry.type, segmentInquiry.priceLabel
    `),
    db.execute(sql`
      SELECT p.type AS label, COUNT(DISTINCT v.userId) AS viewers
      FROM property_view_events v
      INNER JOIN properties p ON p.id = v.propertyId
      WHERE p.deleted = 0
      GROUP BY p.type
    `),
    db.execute(sql`
      SELECT COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS label,
        COUNT(DISTINCT v.userId) AS viewers
      FROM property_view_events v
      INNER JOIN properties p ON p.id = v.propertyId
      WHERE p.deleted = 0
      GROUP BY label
    `),
    db.execute(sql`
      SELECT priceView.label, COUNT(DISTINCT priceView.userId) AS viewers
      FROM (
        SELECT v.userId,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS label
        FROM property_view_events v
        INNER JOIN properties p ON p.id = v.propertyId
        WHERE p.deleted = 0
      ) priceView
      GROUP BY priceView.label
    `),
    db.execute(sql`
      SELECT segmentView.area, segmentView.type, segmentView.priceLabel,
        COUNT(DISTINCT segmentView.userId) AS viewers
      FROM (
        SELECT v.userId,
          COALESCE(NULLIF(REGEXP_SUBSTR(p.address, '^(北海道|東京都|京都府|大阪府|.{2,3}県)'), ''), '地域不明') AS area,
          p.type,
          CASE
            WHEN p.price IS NULL THEN '価格未設定'
            WHEN p.price < 30000000 THEN '3,000万円未満'
            WHEN p.price < 50000000 THEN '3,000〜5,000万円'
            WHEN p.price < 100000000 THEN '5,000万〜1億円'
            WHEN p.price < 300000000 THEN '1億〜3億円'
            WHEN p.price < 500000000 THEN '3億〜5億円'
            WHEN p.price < 700000000 THEN '5億〜7億円'
            WHEN p.price < 1000000000 THEN '7億〜10億円'
            WHEN p.price < 2000000000 THEN '10億〜20億円'
            WHEN p.price < 5000000000 THEN '20億〜50億円'
            ELSE '50億円以上'
          END AS priceLabel
        FROM property_view_events v
        INNER JOIN properties p ON p.id = v.propertyId
        WHERE p.deleted = 0
      ) segmentView
      GROUP BY segmentView.area, segmentView.type, segmentView.priceLabel
    `),
    db.execute(sql`
      WITH eligible_activity AS (
        SELECT
          COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, u.lastActiveAt AS createdAt
        FROM users u
        WHERE u.role = 'user' AND u.status = 'active'
          AND u.lastActiveAt IS NOT NULL
        UNION ALL
        SELECT
          COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, a.createdAt
        FROM activity_logs a
        INNER JOIN users u ON u.id = a.userId
        WHERE u.role = 'user' AND u.status = 'active'
          AND a.action NOT LIKE 'admin_%'
          AND a.action NOT IN ('login_error')
        UNION ALL
        SELECT
          COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, v.viewedAt AS createdAt
        FROM property_view_events v
        INNER JOIN users u ON u.id = v.userId
        WHERE u.role = 'user' AND u.status = 'active'
      ),
      today_activity AS (
        SELECT companyKey, COUNT(*) AS operations
        FROM eligible_activity
        WHERE createdAt >= CURRENT_DATE AND createdAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)
        GROUP BY companyKey
      ),
      first_activity AS (
        SELECT userId, MIN(createdAt) AS firstAt
        FROM eligible_activity
        GROUP BY userId
      ),
      today_users AS (
        SELECT DISTINCT userId FROM eligible_activity
        WHERE createdAt >= CURRENT_DATE AND createdAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)
      ),
      top_three AS (
        SELECT operations FROM today_activity ORDER BY operations DESC LIMIT 3
      )
      SELECT
        (SELECT COUNT(*) FROM today_activity) AS activeCompanies,
        (SELECT COUNT(DISTINCT COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)))
          FROM property_view_events v INNER JOIN users u ON u.id = v.userId
          WHERE u.role = 'user' AND u.status = 'active'
            AND v.viewedAt >= CURRENT_DATE AND v.viewedAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)) AS viewingCompanies,
        (SELECT COUNT(DISTINCT COALESCE(NULLIF(TRIM(sender.company), ''), CONCAT('user:', sender.id)))
          FROM direct_messages dm
          INNER JOIN users sender ON sender.id = dm.senderId
          INNER JOIN properties p ON p.id = dm.propertyId
          WHERE sender.role = 'user' AND sender.status = 'active' AND dm.senderId != p.userId
            AND dm.createdAt >= CURRENT_DATE AND dm.createdAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)) AS inquiryCompanies,
        (SELECT COUNT(DISTINCT COALESCE(NULLIF(TRIM(owner.company), ''), CONCAT('user:', owner.id)))
          FROM properties p INNER JOIN users owner ON owner.id = p.userId
          WHERE owner.role IN ('user', 'management') AND owner.status = 'active'
            AND p.publishedAt >= CURRENT_DATE AND p.publishedAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)) AS listingCompanies,
        (SELECT COUNT(*) FROM today_users t INNER JOIN first_activity f ON f.userId = t.userId
          WHERE f.firstAt >= CURRENT_DATE) AS firstUsers,
        (SELECT COUNT(*) FROM today_users t INNER JOIN first_activity f ON f.userId = t.userId
          WHERE f.firstAt < CURRENT_DATE) AS returningUsers,
        COALESCE(ROUND(
          (SELECT SUM(operations) FROM top_three) * 100 /
          NULLIF((SELECT SUM(operations) FROM today_activity), 0), 1
        ), 0) AS topThreeShare
    `),
    db.execute(sql`
      WITH RECURSIVE days AS (
        SELECT CURRENT_DATE AS day
        UNION ALL
        SELECT DATE_SUB(day, INTERVAL 1 DAY) FROM days
        WHERE day > DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
      ),
      eligible_activity AS (
        SELECT COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, u.lastActiveAt AS createdAt
        FROM users u
        WHERE u.role = 'user' AND u.status = 'active'
          AND u.lastActiveAt IS NOT NULL
        UNION ALL
        SELECT COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, a.createdAt
        FROM activity_logs a
        INNER JOIN users u ON u.id = a.userId
        WHERE u.role = 'user' AND u.status = 'active'
          AND a.action NOT LIKE 'admin_%' AND a.action NOT IN ('login_error')
        UNION ALL
        SELECT COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id)) AS companyKey,
          u.id AS userId, v.viewedAt AS createdAt
        FROM property_view_events v
        INNER JOIN users u ON u.id = v.userId
        WHERE u.role = 'user' AND u.status = 'active'
      ),
      user_first AS (
        SELECT userId, DATE(MIN(createdAt)) AS firstDay
        FROM eligible_activity GROUP BY userId
      ),
      daily_company_activity AS (
        SELECT DATE(createdAt) AS day, companyKey, COUNT(*) AS operations
        FROM eligible_activity
        WHERE createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(createdAt), companyKey
      ),
      ranked_activity AS (
        SELECT day, companyKey, operations,
          ROW_NUMBER() OVER (PARTITION BY day ORDER BY operations DESC, companyKey) AS activityRank
        FROM daily_company_activity
      ),
      activity_daily AS (
        SELECT a.day, COUNT(*) AS activeCompanies, SUM(a.operations) AS totalOperations,
          SUM(CASE WHEN a.activityRank <= 3 THEN a.operations ELSE 0 END) AS topThreeOperations
        FROM ranked_activity a
        GROUP BY a.day
      ),
      daily_user_activity AS (
        SELECT DISTINCT DATE(createdAt) AS day, userId FROM eligible_activity
        WHERE createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
      ),
      user_daily AS (
        SELECT a.day, SUM(f.firstDay = a.day) AS firstUsers,
          SUM(f.firstDay < a.day) AS returningUsers
        FROM daily_user_activity a INNER JOIN user_first f ON f.userId = a.userId
        GROUP BY a.day
      ),
      viewing_daily AS (
        SELECT DATE(v.viewedAt) AS day,
          COUNT(DISTINCT COALESCE(NULLIF(TRIM(u.company), ''), CONCAT('user:', u.id))) AS viewingCompanies
        FROM property_view_events v INNER JOIN users u ON u.id = v.userId
        WHERE u.role = 'user' AND u.status = 'active'
          AND v.viewedAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(v.viewedAt)
      ),
      inquiry_daily AS (
        SELECT DATE(dm.createdAt) AS day,
          COUNT(DISTINCT COALESCE(NULLIF(TRIM(sender.company), ''), CONCAT('user:', sender.id))) AS inquiryCompanies
        FROM direct_messages dm
        INNER JOIN users sender ON sender.id = dm.senderId
        INNER JOIN properties p ON p.id = dm.propertyId
        WHERE sender.role = 'user' AND sender.status = 'active' AND dm.senderId != p.userId
          AND dm.createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(dm.createdAt)
      ),
      listing_daily AS (
        SELECT DATE(p.publishedAt) AS day,
          COUNT(DISTINCT COALESCE(NULLIF(TRIM(owner.company), ''), CONCAT('user:', owner.id))) AS listingCompanies
        FROM properties p INNER JOIN users owner ON owner.id = p.userId
        WHERE owner.role IN ('user', 'management') AND owner.status = 'active'
          AND p.publishedAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(p.publishedAt)
      )
      SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS day,
        COALESCE(a.activeCompanies, 0) AS activeCompanies,
        COALESCE(v.viewingCompanies, 0) AS viewingCompanies,
        COALESCE(i.inquiryCompanies, 0) AS inquiryCompanies,
        COALESCE(l.listingCompanies, 0) AS listingCompanies,
        COALESCE(u.firstUsers, 0) AS firstUsers,
        COALESCE(u.returningUsers, 0) AS returningUsers,
        COALESCE(ROUND(a.topThreeOperations * 100 / NULLIF(a.totalOperations, 0), 1), 0) AS topThreeShare
      FROM days d
      LEFT JOIN activity_daily a ON a.day = d.day
      LEFT JOIN user_daily u ON u.day = d.day
      LEFT JOIN viewing_daily v ON v.day = d.day
      LEFT JOIN inquiry_daily i ON i.day = d.day
      LEFT JOIN listing_daily l ON l.day = d.day
      ORDER BY d.day DESC
    `),
  ]);

  const rows = (result: any) => (result?.[0] ?? []) as any[];
  const activity = rows(activityResult).map(row => Number(row.events));
  const total = Number(rows(totalResult)[0]?.total ?? 0);
  const active = activity.length;
  const actionLabels: Record<string, string> = {
    property_create: "物件登録",
    search: "AI・キーワード検索",
    memo_save: "物件メモ",
    dm_send: "DM送信",
    dm_attachment_send: "添付付きDM",
    contact_share: "連絡先共有",
    business_card_send: "名刺送付",
    business_card_documents_send: "名刺・物件資料送付",
    buyer_preference_save: "希望条件登録",
    property_match_results_open: "物件マッチング",
    property_search_create: "物件募集",
    property_search_propose: "物件提案",
    property_search_accept: "提案承認",
    document_generate: "紹介資料作成",
    terms_agree: "利用規約同意",
    support_report: "ご意見箱",
  };
  const mapMarketRows = (queryResult: any) => rows(queryResult).map(row => ({
    label: String(row.label ?? "未設定"),
    properties: Number(row.properties ?? 0),
    views: Number(row.views ?? 0),
    uniqueViewers: Number(row.uniqueViewers ?? 0),
    inquiries: Number(row.inquiries ?? 0),
  }));
  const inquiryMap = (queryResult: any) => new Map<string, number>(
    rows(queryResult).map(row => [String(row.label), Number(row.inquiries ?? 0)] as [string, number])
  );
  const typeInquiries = inquiryMap(uniqueInquiryByTypeResult);
  const areaInquiries = inquiryMap(uniqueInquiryByAreaResult);
  const priceInquiries = inquiryMap(uniqueInquiryByPriceResult);
  const segmentInquiries = new Map<string, number>(
    rows(uniqueInquiryBySegmentResult).map(row => [
      `${String(row.area)}\u0000${String(row.type)}\u0000${String(row.priceLabel)}`,
      Number(row.inquiries ?? 0),
    ] as [string, number])
  );
  const viewerMap = (queryResult: any) => new Map<string, number>(
    rows(queryResult).map(row => [String(row.label), Number(row.viewers ?? 0)] as [string, number])
  );
  const typeViewers = viewerMap(uniqueViewerByTypeResult);
  const areaViewers = viewerMap(uniqueViewerByAreaResult);
  const priceViewers = viewerMap(uniqueViewerByPriceResult);
  const segmentViewers = new Map<string, number>(
    rows(uniqueViewerBySegmentResult).map(row => [
      `${String(row.area)}\u0000${String(row.type)}\u0000${String(row.priceLabel)}`,
      Number(row.viewers ?? 0),
    ] as [string, number])
  );

  return {
    growth: rows(growthResult).map(row => ({
      month: String(row.month),
      newUsers: Number(row.newUsers),
      newProperties: Number(row.newProperties),
    })),
    propertyTypes: rows(typeResult).map(row => ({
      name: String(row.name),
      count: Number(row.count),
      averagePrice: Number(row.averagePrice ?? 0),
    })),
    priceInterest: rows(priceResult).map(row => ({
      label: String(row.label),
      properties: Number(row.properties),
      views: Number(row.views),
      favorites: Number(row.favorites),
    })),
    marketByType: mapMarketRows(marketByTypeResult)
      .map(row => ({ ...row, viewPropertyPairs: row.uniqueViewers, inquiryPropertyPairs: row.inquiries, uniqueViewers: typeViewers.get(row.label) ?? 0, inquiries: typeInquiries.get(row.label) ?? 0 }))
      .sort((a, b) => b.inquiries - a.inquiries || b.uniqueViewers - a.uniqueViewers || b.properties - a.properties),
    marketByArea: mapMarketRows(marketByAreaResult)
      .map(row => ({ ...row, viewPropertyPairs: row.uniqueViewers, inquiryPropertyPairs: row.inquiries, uniqueViewers: areaViewers.get(row.label) ?? 0, inquiries: areaInquiries.get(row.label) ?? 0 })),
    marketByPrice: mapMarketRows(marketByPriceResult)
      .map(row => ({ ...row, viewPropertyPairs: row.uniqueViewers, inquiryPropertyPairs: row.inquiries, uniqueViewers: priceViewers.get(row.label) ?? 0, inquiries: priceInquiries.get(row.label) ?? 0 })),
    marketSegments: rows(marketSegmentsResult).map(row => ({
      area: String(row.area ?? "地域不明"),
      type: String(row.type ?? "種別不明"),
      priceLabel: String(row.priceLabel ?? "価格未設定"),
      properties: Number(row.properties ?? 0),
      uniqueViewers: segmentViewers.get(`${String(row.area)}\u0000${String(row.type)}\u0000${String(row.priceLabel)}`) ?? 0,
      inquiryPropertyPairs: Number(row.inquiries ?? 0),
      inquiries: segmentInquiries.get(`${String(row.area)}\u0000${String(row.type)}\u0000${String(row.priceLabel)}`) ?? 0,
    })).sort((a, b) => b.inquiries - a.inquiries || b.properties - a.properties),
    engagement: {
      total,
      active,
      power: activity.filter(n => n >= 10).length,
      regular: activity.filter(n => n >= 3 && n < 10).length,
      light: activity.filter(n => n >= 1 && n < 3).length,
      dormant: Math.max(0, total - active),
    },
    funnel: {
      viewed: Number(rows(funnelResult)[0]?.viewed ?? 0),
      documented: Number(rows(funnelResult)[0]?.documented ?? 0),
      messaged: Number(rows(funnelResult)[0]?.messaged ?? 0),
    },
    today: {
      activeCompanies: Number(rows(todayResult)[0]?.activeCompanies ?? 0),
      viewingCompanies: Number(rows(todayResult)[0]?.viewingCompanies ?? 0),
      inquiryCompanies: Number(rows(todayResult)[0]?.inquiryCompanies ?? 0),
      listingCompanies: Number(rows(todayResult)[0]?.listingCompanies ?? 0),
      firstUsers: Number(rows(todayResult)[0]?.firstUsers ?? 0),
      returningUsers: Number(rows(todayResult)[0]?.returningUsers ?? 0),
      topThreeShare: Number(rows(todayResult)[0]?.topThreeShare ?? 0),
    },
    dailyTrend: rows(dailyTrendResult).map(row => ({
      day: String(row.day),
      activeCompanies: Number(row.activeCompanies ?? 0),
      viewingCompanies: Number(row.viewingCompanies ?? 0),
      inquiryCompanies: Number(row.inquiryCompanies ?? 0),
      listingCompanies: Number(row.listingCompanies ?? 0),
      firstUsers: Number(row.firstUsers ?? 0),
      returningUsers: Number(row.returningUsers ?? 0),
      topThreeShare: Number(row.topThreeShare ?? 0),
    })),
    features: rows(featureResult).map(row => ({
      action: String(row.action),
      label: actionLabels[String(row.action)] ?? String(row.action),
      count: Number(row.count),
      users: Number(row.users),
    })),
    generatedAt: new Date(),
  };
}

export async function getAllActiveUserEmails(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.status, "active"));
  return rows.map(r => r.email);
}

export async function getActivePropertyOwnerEmails(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .selectDistinct({ email: users.email })
    .from(users)
    .innerJoin(properties, eq(properties.userId, users.id))
    .where(and(eq(users.status, "active"), eq(users.announcementExcluded, 0), eq(properties.deleted, 0)));
  return rows.map(row => row.email);
}

export async function getNotificationRecipients(event: NotificationEvent, channel: NotificationChannel, excludeUserIds: number[] = []) {
 const db = await getDb(); if(!db) return [];
 const rows = await db.select({id:users.id,email:users.email,status:users.status,lineUserId:users.lineUserId,announcementExcluded:users.announcementExcluded,notificationPreferences:users.notificationPreferences,notifyNewProperty:users.notifyNewProperty,notifyPropertySearch:users.notifyPropertySearch,notifyDm:users.notifyDm,notifyAnnounce:users.notifyAnnounce}).from(users).where(eq(users.status,"active"));
 return rows.filter(user=>!excludeUserIds.includes(user.id) && canReceiveNotification(user,event,channel)).map(user=>({id:user.id,email:user.email,lineUserId:user.lineUserId}));
}
export async function getNotificationRecipient(userId: number, event: NotificationEvent, channel: NotificationChannel) {
 return (await getNotificationRecipients(event,channel)).find(user=>user.id===userId) ?? null;
}
export async function getActiveUserEmailsForNotify(type: NotificationEvent, excludeUserIds: number[] = []) {
 return (await getNotificationRecipients(type,"email",excludeUserIds)).map(user=>user.email);
}
export async function getUserEmailIfNotify(userId: number, type: NotificationEvent): Promise<string|null> {
 return (await getNotificationRecipient(userId,type,"email"))?.email ?? null;
}
export async function updateNotifySettings(userId: number, settings: {notifyNewProperty:number;notifyPropertySearch:number;notifyDm:number;notifyAnnounce:number;notificationPreferences?:NotificationPreferences}) {
 const db=await getDb();if(!db)throw new Error("Database not available");
 if(!settings.notificationPreferences){const user=await getUserById(userId);if(user?.notificationPreferences){const prefs=notificationPreferences(user);prefs.newProperty.email=settings.notifyNewProperty===1;prefs.propertySearch.email=settings.notifyPropertySearch===1;prefs.dm.email=settings.notifyDm===1;prefs.announce.email=settings.notifyAnnounce===1;settings={...settings,notificationPreferences:prefs};}}
 await db.update(users).set(settings).where(eq(users.id,userId));
}

export async function getVisibilitySettings(userId: number) {
  const db = await getDb();
  if (!db) return { showCompany: 1, showPhone: 1, showFax: 1, showUrl: 1 };
  const rows = await db
    .select({
      showCompany: users.showCompany,
      showPhone: users.showPhone,
      showFax: users.showFax,
      showUrl: users.showUrl,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0] ?? { showCompany: 1, showPhone: 1, showFax: 1, showUrl: 1 };
}

export async function updateVisibilitySettings(
  userId: number,
  settings: { showCompany: number }
) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set(settings).where(eq(users.id, userId));
}

export async function getNotifySettings(userId: number) {
 const user=await getUserById(userId);
 if(!user)throw new Error("User not found");
 return {notifyNewProperty:user.notifyNewProperty,notifyPropertySearch:user.notifyPropertySearch,notifyDm:user.notifyDm,notifyAnnounce:user.notifyAnnounce,notificationPreferences:notificationPreferences(user),lineLinked:!!user.lineUserId};
}

export async function getPropertySearchDigestData(start: Date, end: Date) {
  const db = await getDb();
  if (!db) return { requests: [], recipients: [] };
  const requests = await db
    .select({
      id: propertySearchRequests.id,
      title: propertySearchRequests.title,
      areas: propertySearchRequests.areas,
      propertyTypes: propertySearchRequests.propertyTypes,
      minPrice: propertySearchRequests.minPrice,
      maxPrice: propertySearchRequests.maxPrice,
      minArea: propertySearchRequests.minArea,
      maxArea: propertySearchRequests.maxArea,
      purchaseTiming: propertySearchRequests.purchaseTiming,
    })
    .from(propertySearchRequests)
    .where(
      and(
        inArray(propertySearchRequests.status, ["active", "negotiating"]),
        gte(propertySearchRequests.publishedAt, start),
        lt(propertySearchRequests.publishedAt, end)
      )
    )
    .orderBy(propertySearchRequests.publishedAt);
  const recipients = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.status, "active"), eq(users.notifyPropertySearch, 1), eq(users.announcementExcluded, 0)));
  return { requests, recipients };
}

export async function hasActivePropertySearchRequests() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: propertySearchRequests.id }).from(propertySearchRequests).where(and(
    inArray(propertySearchRequests.status, ["active", "negotiating"]),
    eq(propertySearchRequests.adminHidden, 0),
    sql`${propertySearchRequests.publishedAt} IS NOT NULL`,
    sql`${propertySearchRequests.expiresAt} > NOW()`
  )).limit(1);
  return rows.length > 0;
}

export async function getPropertySearchPublicationData(requestId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const requests = await db.select().from(propertySearchRequests).where(and(
    eq(propertySearchRequests.id, requestId),
    eq(propertySearchRequests.adminHidden, 0),
    inArray(propertySearchRequests.status, ["active", "negotiating"]),
    sql`${propertySearchRequests.publishedAt} IS NOT NULL`,
    sql`${propertySearchRequests.expiresAt} > NOW()`
  ));
  const emailRecipients=await getNotificationRecipients("propertySearch","email");
  const lineRecipients=await getNotificationRecipients("propertySearch","line");
  const all=new Map<number,{email:string;lineUserId:string|null;sendEmail:boolean}>();
  for(const user of emailRecipients)all.set(user.id,{email:user.email,lineUserId:null,sendEmail:true});
  for(const user of lineRecipients)all.set(user.id,{email:user.email,sendEmail:all.get(user.id)?.sendEmail??false,lineUserId:user.lineUserId});
  return {requests,recipients:[...all.values()]};
}

export async function claimPropertySearchPublication(requestId: number, recipientCount: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.execute(sql`INSERT IGNORE INTO property_search_publication_deliveries (requestId, recipientCount) VALUES (${requestId}, ${recipientCount})`);
  return (result[0] as any).affectedRows === 1;
}

export async function completePropertySearchPublication(requestId: number, sentCount: number, status: "sent" | "error", lineSentCount = 0, lineRecipientCount = 0) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`UPDATE property_search_publication_deliveries SET sentCount=${sentCount}, lineSentCount=${lineSentCount}, lineRecipientCount=${lineRecipientCount}, status=${status}, completedAt=NOW() WHERE requestId=${requestId}`);
}

function notifyPublishedPropertySearch(requestId: number) {
  import("./_core/propertySearchPublication").then(({ sendPropertySearchPublication }) => sendPropertySearchPublication(requestId))
    .catch(error => console.error("[PropertySearchPublication]", requestId, error));
}

export async function claimPropertySearchDigest(
  digestDate: string,
  requestCount: number,
  recipientCount: number
) {
  const db = await getDb();
  if (!db) return false;
  const result: any = await db.execute(sql`
    INSERT IGNORE INTO property_search_digest_deliveries
      (digestDate, requestCount, recipientCount, status)
    VALUES (${digestDate}, ${requestCount}, ${recipientCount}, 'sending')
  `);
  return Number(result?.[0]?.affectedRows ?? 0) > 0;
}

export async function completePropertySearchDigest(
  digestDate: string,
  sentCount: number,
  status: "sent" | "error"
) {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    UPDATE property_search_digest_deliveries
    SET sentCount = ${sentCount}, status = ${status}, completedAt = NOW()
    WHERE digestDate = ${digestDate}
  `);
}

// ---- Properties ----

type RecentAttentionCounts = {
  recentViewCount: number;
  recentFavoriteCount: number;
  recentInquiryCount: number;
};

const RECENT_ATTENTION_CACHE_MS = 5 * 60 * 1000;
let recentAttentionCache:
  | { expiresAt: number; data: Map<number, RecentAttentionCounts> }
  | undefined;
let recentAttentionPromise:
  | Promise<Map<number, RecentAttentionCounts>>
  | undefined;
let publicHighlightsCache:
  | { expiresAt: number; data: PublicPropertyHighlight[] }
  | undefined;
let publicShowcaseCache:
  | {
      expiresAt: number;
      data: {
        attention: PublicPropertyHighlight[];
        newest: PublicPropertyHighlight[];
      };
    }
  | undefined;

function invalidatePublicHighlights() {
  publicHighlightsCache = undefined;
  publicShowcaseCache = undefined;
}

function getRecentPropertyAttentionCounts() {
  if (recentAttentionCache && recentAttentionCache.expiresAt > Date.now()) {
    return recentAttentionCache.data;
  }
  const current =
    recentAttentionCache?.data ?? new Map<number, RecentAttentionCounts>();
  if (recentAttentionPromise) return current;

  recentAttentionPromise = (async () => {
    const db = await getDb();
    if (!db) return new Map<number, RecentAttentionCounts>();
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [views, favoriteRows, inquiries] = await Promise.all([
      db
        .select({
          propertyId: propertyViewEvents.propertyId,
          count: sql<number>`COUNT(DISTINCT ${propertyViewEvents.userId})`.as(
            "recentViewCount"
          ),
        })
        .from(propertyViewEvents)
        .innerJoin(properties, eq(propertyViewEvents.propertyId, properties.id))
        .where(
          and(
            gte(propertyViewEvents.viewedAt, cutoff),
            ne(propertyViewEvents.userId, properties.userId)
          )
        )
        .groupBy(propertyViewEvents.propertyId),
      db
        .select({
          propertyId: favorites.propertyId,
          count: sql<number>`COUNT(DISTINCT ${favorites.userId})`.as(
            "recentFavoriteCount"
          ),
        })
        .from(favorites)
        .where(gte(favorites.createdAt, cutoff))
        .groupBy(favorites.propertyId),
      db
        .select({
          propertyId: directMessages.propertyId,
          count: sql<number>`COUNT(DISTINCT ${directMessages.senderId})`.as(
            "recentInquiryCount"
          ),
        })
        .from(directMessages)
        .innerJoin(properties, eq(directMessages.propertyId, properties.id))
        .where(
          and(
            gte(directMessages.createdAt, cutoff),
            ne(directMessages.senderId, properties.userId)
          )
        )
        .groupBy(directMessages.propertyId),
    ]);
    const data = new Map<number, RecentAttentionCounts>();
    const getCounts = (propertyId: number) => {
      const existing = data.get(propertyId);
      if (existing) return existing;
      const counts = {
        recentViewCount: 0,
        recentFavoriteCount: 0,
        recentInquiryCount: 0,
      };
      data.set(propertyId, counts);
      return counts;
    };
    for (const row of views) {
      getCounts(row.propertyId).recentViewCount = Number(row.count);
    }
    for (const row of favoriteRows) {
      getCounts(row.propertyId).recentFavoriteCount = Number(row.count);
    }
    for (const row of inquiries) {
      if (row.propertyId !== null) {
        getCounts(row.propertyId).recentInquiryCount = Number(row.count);
      }
    }
    recentAttentionCache = {
      expiresAt: Date.now() + RECENT_ATTENTION_CACHE_MS,
      data,
    };
    return data;
  })()
    .catch(error => {
      // Attention badges are optional. A failed aggregate must never take the
      // property list or detail page down; keep serving the last good result.
      console.warn("[attention] Failed to refresh recent counts:", error);
      return current;
    })
    .finally(() => {
      recentAttentionPromise = undefined;
    });
  return current;
}

async function getRecentPropertyAttentionCountsForPublicPage() {
  const current = getRecentPropertyAttentionCounts();
  if (!recentAttentionPromise) return current;
  return Promise.race([
    recentAttentionPromise,
    new Promise<Map<number, RecentAttentionCounts>>(resolve =>
      setTimeout(() => resolve(current), 1500)
    ),
  ]);
}

function withRecentAttention<T extends { id: number }>(
  property: T,
  counts: Map<number, RecentAttentionCounts>
) {
  return {
    ...property,
    ...(counts.get(property.id) ?? {
      recentViewCount: 0,
      recentFavoriteCount: 0,
      recentInquiryCount: 0,
    }),
  };
}

export type PublicPropertyHighlight = {
  area: string;
  type: string;
  priceBand: string;
  sizeLabel: string | null;
  attention: boolean;
};

function publicArea(address: string) {
  return publicAreaLabel(address) || "エリア非公開";
}

function publicPriceBand(price: number | null) {
  if (price === null) return "価格応相談";
  if (price < 10_000_000) return "1,000万円未満";
  if (price < 100_000_000) return `${Math.floor(price / 10_000_000)}千万円台`;
  return `${Math.floor(price / 100_000_000)}億円台`;
}

function publicSizeLabel(
  type: string,
  landArea: number | null,
  buildingArea: number | null
) {
  const isLand = type === "土地";
  const area = isLand ? landArea : (buildingArea ?? landArea);
  if (area === null || area <= 0) return null;
  const rounded = Math.round(area * 100) / 100;
  return `${isLand || buildingArea === null ? "土地" : "建物"} ${rounded.toLocaleString("ja-JP")}㎡`;
}

export async function getPublicPropertyHighlights() {
  if (publicHighlightsCache && publicHighlightsCache.expiresAt > Date.now()) {
    return publicHighlightsCache.data;
  }
  const previous = publicHighlightsCache?.data ?? [];
  try {
    const db = await getDb();
    if (!db) return previous;
    const rows = await db
      .select({
        id: properties.id,
        address: properties.address,
        type: properties.type,
        price: properties.price,
        landArea: properties.landArea,
        buildingArea: properties.buildingArea,
        publishedAt: properties.publishedAt,
        createdAt: properties.createdAt,
      })
      .from(properties)
      .where(
        and(
          eq(properties.deleted, 0),
          eq(properties.published, 1),
          eq(properties.visibilityScope, "public"),
          ne(properties.status, "sold"),
          eq(properties.externalListingConsent, 1)
        )
      )
      .orderBy(desc(properties.publishedAt), desc(properties.createdAt))
      .limit(20);
    const counts = await getRecentPropertyAttentionCountsForPublicPage();
    const candidates = rows.map(row => {
      const recent = counts.get(row.id);
      return {
        id: row.id,
        address: row.address,
        area: publicArea(row.address),
        type: row.type,
        priceBand: publicPriceBand(row.price),
        sizeLabel: publicSizeLabel(row.type, row.landArea, row.buildingArea),
        registeredAt: row.publishedAt ?? row.createdAt,
        attention: isPropertyAttentionWorthy(recent ?? {}),
      };
    });
    const data: PublicPropertyHighlight[] = diversifySameDayByPrefecture(
      candidates,
      {
        getAddress: item => item.address,
        getDate: item => item.registeredAt,
      }
    )
      .slice(0, 3)
      .map(({ id: _id, address: _address, registeredAt: _registeredAt, ...item }) => item);
    publicHighlightsCache = {
      expiresAt: Date.now() + (data.length > 0 ? 5 * 60 * 1000 : 15 * 1000),
      data,
    };
    return data;
  } catch (error) {
    console.warn("[public-highlights] Failed to refresh:", error);
    return previous;
  }
}

export async function getPublicPropertyShowcase() {
  if (publicShowcaseCache && publicShowcaseCache.expiresAt > Date.now()) {
    return publicShowcaseCache.data;
  }
  const previous = publicShowcaseCache?.data ?? { attention: [], newest: [] };
  try {
    const db = await getDb();
    if (!db) return previous;
    const rows = await db
      .select({
        id: properties.id,
        address: properties.address,
        type: properties.type,
        price: properties.price,
        landArea: properties.landArea,
        buildingArea: properties.buildingArea,
        publishedAt: properties.publishedAt,
        createdAt: properties.createdAt,
      })
      .from(properties)
      .where(
        and(
          eq(properties.deleted, 0),
          eq(properties.published, 1),
          eq(properties.visibilityScope, "public"),
          ne(properties.status, "sold"),
          eq(properties.externalListingConsent, 1)
        )
      )
      .orderBy(desc(properties.publishedAt), desc(properties.createdAt))
      .limit(50);
    const counts = await getRecentPropertyAttentionCountsForPublicPage();
    const candidates = rows.map(row => ({
      id: row.id,
      address: row.address,
      area: publicArea(row.address),
      type: row.type,
      priceBand: publicPriceBand(row.price),
      sizeLabel: publicSizeLabel(row.type, row.landArea, row.buildingArea),
      registeredAt: row.publishedAt ?? row.createdAt,
      attention: isPropertyAttentionWorthy(counts.get(row.id) ?? {}),
    }));
    const attentionCandidates = diversifySameDayByPrefecture(
      candidates.filter(item => item.attention),
      {
        getAddress: item => item.address,
        getDate: item => item.registeredAt,
      }
    )
      .slice(0, 3);
    const attentionIds = new Set(attentionCandidates.map(item => item.id));
    const newestCandidates = diversifySameDayByPrefecture(
      candidates.filter(item => !attentionIds.has(item.id)),
      {
        getAddress: item => item.address,
        getDate: item => item.registeredAt,
      }
    )
      .slice(0, 6);
    const toPublicHighlight = ({
      id: _id,
      address: _address,
      registeredAt: _registeredAt,
      ...item
    }: (typeof candidates)[number]): PublicPropertyHighlight => item;
    const data = {
      attention: attentionCandidates.map(toPublicHighlight),
      newest: newestCandidates.map(item => ({
        ...toPublicHighlight(item),
        attention: false,
      })),
    };
    publicShowcaseCache = {
      expiresAt:
        Date.now() +
        (data.attention.length + data.newest.length > 0
          ? 5 * 60 * 1000
          : 15 * 1000),
      data,
    };
    return data;
  } catch (error) {
    console.warn("[public-showcase] Failed to refresh:", error);
    return previous;
  }
}

export async function listProperties(viewerUserId?: number) {
  const db = await getDb();
  if (!db) return [];
  const favCountSub = db
    .select({ propertyId: favorites.propertyId, cnt: count().as("cnt") })
    .from(favorites)
    .groupBy(favorites.propertyId)
    .as("fav_count");
  const inquiryCountSub = db
    .select({
      propertyId: directMessages.propertyId,
      inquiryCnt: sql<number>`COUNT(DISTINCT ${directMessages.senderId})`.as(
        "inquiryCnt"
      ),
    })
    .from(directMessages)
    .innerJoin(properties, eq(directMessages.propertyId, properties.id))
    .where(sql`${directMessages.senderId} != ${properties.userId}`)
    .groupBy(directMessages.propertyId)
    .as("inquiry_count");
  const baseWhere = eq(properties.deleted, 0);
  const visibilityFilter = viewerUserId
    ? sql`(
        ${properties.userId} = ${viewerUserId}
        OR (${properties.published} = 1 AND ${properties.visibilityScope} = 'proposal' AND ${properties.proposalTargetUserId} = ${viewerUserId})
        OR (${properties.published} = 1 AND ${properties.visibilityScope} = 'public' AND NOT EXISTS (
          SELECT 1 FROM property_exclusions pe
          WHERE pe.propertyId = ${properties.id} AND pe.userId = ${viewerUserId}
        ))
      )`
    : sql`${properties.published} = 1 AND ${properties.visibilityScope} = 'public'`;
  const rows = await db
    .select({
      id: properties.id,
      userId: properties.userId,
      name: properties.name,
      address: properties.address,
      lotNumber: properties.lotNumber,
      transport: properties.transport,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      landArea: properties.landArea,
      landCategory: properties.landCategory,
      rights: properties.rights,
      buildingArea: properties.buildingArea,
      structure: properties.structure,
      buildingAge: properties.buildingAge,
      zoning: properties.zoning,
      fireProtection: properties.fireProtection,
      access: properties.access,
      heightDistrict: properties.heightDistrict,
      otherRestrictions: properties.otherRestrictions,
      socialIntroduction: properties.socialIntroduction,
      negotiation: properties.negotiation,
      remarks: properties.remarks,
      viewCount: properties.viewCount,
      published: properties.published,
      publishedAt: properties.publishedAt,
      scheduledPublishAt: properties.scheduledPublishAt,
      scheduleCronTaskUid: properties.scheduleCronTaskUid,
      scheduledPublishNotify: properties.scheduledPublishNotify,
      scheduledPublishCreatedAt: properties.scheduledPublishCreatedAt,
      visibilityScope: properties.visibilityScope,
      proposalTargetUserId: properties.proposalTargetUserId,
      proposalRequestId: properties.proposalRequestId,
      externalListingConsent: properties.externalListingConsent,
      externalPriceVisible: properties.externalPriceVisible,
      externalListingConsentedAt: properties.externalListingConsentedAt,
      proposalRequestTitle: propertySearchRequests.title,
      createdAt: properties.createdAt,
      userName: users.name,
      userCompany: users.company,
      userVerified:
        sql<number>`CASE WHEN ${users.verified} = 1 AND ${users.businessCardBase64} IS NOT NULL THEN 1 ELSE 0 END`.as(
          "userVerified"
        ),
      favoriteCount: sql<number>`COALESCE(${favCountSub.cnt}, 0)`.as(
        "favoriteCount"
      ),
      inquiryCount: sql<number>`COALESCE(${inquiryCountSub.inquiryCnt}, 0)`.as(
        "inquiryCount"
      ),
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .leftJoin(
      propertySearchRequests,
      eq(properties.proposalRequestId, propertySearchRequests.id)
    )
    .leftJoin(favCountSub, eq(properties.id, favCountSub.propertyId))
    .leftJoin(inquiryCountSub, eq(properties.id, inquiryCountSub.propertyId))
    .where(visibilityFilter ? and(baseWhere, visibilityFilter) : baseWhere)
    .orderBy(desc(properties.publishedAt), desc(properties.createdAt));
  const attentionCounts = getRecentPropertyAttentionCounts();
  return rows.map(property => withRecentAttention(property, attentionCounts));
}

type PropertyMatchCriteria = {
  areas: string[];
  propertyTypes: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  minArea?: number | null;
  maxArea?: number | null;
};

export async function findMatchingProperties(
  viewerUserId: number,
  criteria: PropertyMatchCriteria
) {
  const db = await getDb();
  if (!db) return { matches: [], total: 0, warnings: [] as string[] };
  const candidates = await db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      landArea: properties.landArea,
      buildingArea: properties.buildingArea,
    })
    .from(properties)
    .where(
      and(
        eq(properties.deleted, 0),
        eq(properties.published, 1),
        ne(properties.status, "sold"),
        ne(properties.userId, viewerUserId),
        sql`(
        (${properties.visibilityScope} = 'proposal' AND ${properties.proposalTargetUserId} = ${viewerUserId})
        OR (${properties.visibilityScope} = 'public' AND NOT EXISTS (
          SELECT 1 FROM property_exclusions pe
          WHERE pe.propertyId = ${properties.id} AND pe.userId = ${viewerUserId}
        ))
      )`
      )
    );

  const normalize = (value: string) =>
    value
      .replace(/[\s　,、]/g, "")
      .replace(/[都道府県]/g, "")
      .toLowerCase();
  const areaPairs = criteria.areas
    .map(original => ({
      original: original.replace(/[\s　,、]/g, ""),
      normalized: normalize(original),
    }))
    .filter(area => area.normalized);
  const areas = areaPairs.map(area => area.normalized);
  const bareWardPairs = areaPairs.filter(area =>
    /^[^都道府県市区町村]+区$/.test(area.original)
  );
  const getWardParent = (address: string, ward: string) => {
    const compact = address.replace(/[\s　]/g, "");
    const wardIndex = compact.indexOf(ward);
    if (wardIndex < 0) return null;
    const prefix = compact.slice(0, wardIndex);
    const cityEnd = prefix.lastIndexOf("市");
    if (cityEnd >= 0) return prefix.slice(0, cityEnd + 1);
    return prefix.match(/^.*?[都道府県]/)?.[0] ?? prefix;
  };
  const ambiguousPairs = bareWardPairs.filter(area => {
    const parents = new Set(
      candidates.flatMap(property => {
        const parent = getWardParent(property.address ?? "", area.original);
        return parent ? [parent] : [];
      })
    );
    return parents.size > 1;
  });
  const ambiguousAreas = ambiguousPairs.map(area => area.normalized);
  const matchableAreas = areas.filter(area => !ambiguousAreas.includes(area));
  const warnings = ambiguousPairs.map(
    area =>
      `「${area.original}」に該当する掲載物件が複数地域にあるため、都道府県または市まで入力してください。`
  );
  const structuredAreas = matchableAreas.filter(area =>
    /[市区町村]/.test(area)
  );
  const standaloneLocalities = matchableAreas.filter(
    area => !/[市区町村]/.test(area)
  );
  const localityTerms = [
    ...structuredAreas.map(area => area.replace(/^.*?[市区町村]/, "")),
    ...standaloneLocalities,
  ].filter(term => term.length >= 2);
  const administrativeTerms = structuredAreas.flatMap(
    area => area.match(/[^市区町村]{1,12}[市区町村]/g) ?? []
  );
  const hasBudget = criteria.minPrice != null || criteria.maxPrice != null;
  const hasSize = criteria.minArea != null || criteria.maxArea != null;
  const inRange = (
    value: number | null,
    min?: number | null,
    max?: number | null
  ) =>
    value != null &&
    (min == null || value >= min) &&
    (max == null || value <= max);

  const scored = candidates
    .flatMap(property => {
      const reasons: string[] = [];
      let score = 0;
      let possible = 0;
      const address = normalize(property.address ?? "");
      const propertyName = normalize(property.name);
      const fullAreaMatch = structuredAreas.some(
        area =>
          address.includes(area) ||
          (address.length >= 2 && area.includes(address))
      );
      const propertyAdministrativeTerms =
        address.match(/[^市区町村]{1,12}[市区町村]/g) ?? [];
      const administrativeMatch =
        !fullAreaMatch &&
        administrativeTerms.some(term =>
          propertyAdministrativeTerms.some(
            propertyTerm =>
              term === propertyTerm ||
              term.endsWith(propertyTerm) ||
              propertyTerm.endsWith(term)
          )
        );
      const localityMatch =
        !fullAreaMatch &&
        !administrativeMatch &&
        localityTerms.some(
          term => address.includes(term) || propertyName.includes(term)
        );
      const areaMatch = fullAreaMatch || administrativeMatch || localityMatch;
      if (areas.length) {
        possible += 35;
        if (fullAreaMatch) {
          score += 35;
          reasons.push("希望エリアに一致");
        } else if (administrativeMatch) {
          score += 25;
          reasons.push("希望する区・市に一致");
        } else if (localityMatch) {
          score += 22;
          reasons.push("希望エリアの町名に一致");
        }
      }
      const typeMatch = criteria.propertyTypes.includes(property.type);
      if (criteria.propertyTypes.length) {
        possible += 25;
        if (typeMatch) {
          score += 25;
          reasons.push("物件種別に一致");
        }
      }
      if (hasBudget) {
        possible += 25;
        if (inRange(property.price, criteria.minPrice, criteria.maxPrice)) {
          score += 25;
          reasons.push("予算範囲内");
        } else if (property.priceNegotiable === 1) {
          score += 10;
          reasons.push("価格相談可");
        }
      }
      if (hasSize) {
        possible += 15;
        const size =
          property.type === "土地"
            ? property.landArea
            : (property.buildingArea ?? property.landArea);
        if (inRange(size, criteria.minArea, criteria.maxArea)) {
          score += 15;
          reasons.push("希望面積の範囲内");
        }
      }
      if (
        (areas.length && !areaMatch) ||
        (!areas.length && !typeMatch) ||
        possible === 0
      )
        return [];
      const matchScore = Math.round((score / possible) * 100);
      if (matchScore < 70) return [];
      return [{ ...property, score: matchScore, reasons }];
    })
    .sort((a, b) => b.score - a.score || a.id - b.id);

  if (areas.length && !matchableAreas.length)
    return { matches: [], total: 0, warnings };
  return { matches: scored.slice(0, 10), total: scored.length, warnings };
}

export async function getPropertyExclusions(propertyId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: propertyExclusions.id,
      userId: propertyExclusions.userId,
      userName: users.name,
      userCompany: users.company,
    })
    .from(propertyExclusions)
    .leftJoin(users, eq(propertyExclusions.userId, users.id))
    .where(eq(propertyExclusions.propertyId, propertyId));
}

export async function addPropertyExclusion(propertyId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ id: propertyExclusions.id })
    .from(propertyExclusions)
    .where(
      and(
        eq(propertyExclusions.propertyId, propertyId),
        eq(propertyExclusions.userId, userId)
      )
    )
    .limit(1);
  if (existing.length === 0) {
    await db.insert(propertyExclusions).values({ propertyId, userId });
  }
}

export async function removePropertyExclusion(
  propertyId: number,
  userId: number
) {
  const db = await getDb();
  if (!db) return;
  await db
    .delete(propertyExclusions)
    .where(
      and(
        eq(propertyExclusions.propertyId, propertyId),
        eq(propertyExclusions.userId, userId)
      )
    );
}

export async function getPropertyExcludedUserIds(
  propertyId: number
): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ userId: propertyExclusions.userId })
    .from(propertyExclusions)
    .where(eq(propertyExclusions.propertyId, propertyId));
  return rows.map(r => r.userId);
}

export async function getPropertyById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const favCountSub = db
    .select({ propertyId: favorites.propertyId, cnt: count().as("cnt") })
    .from(favorites)
    .groupBy(favorites.propertyId)
    .as("fav_count");
  const inquiryCountSub = db
    .select({
      propertyId: directMessages.propertyId,
      inquiryCnt: sql<number>`COUNT(DISTINCT ${directMessages.senderId})`.as(
        "inquiryCnt"
      ),
    })
    .from(directMessages)
    .innerJoin(properties, eq(directMessages.propertyId, properties.id))
    .where(sql`${directMessages.senderId} != ${properties.userId}`)
    .groupBy(directMessages.propertyId)
    .as("inquiry_count");
  const result = await db
    .select({
      id: properties.id,
      userId: properties.userId,
      name: properties.name,
      address: properties.address,
      lotNumber: properties.lotNumber,
      type: properties.type,
      status: properties.status,
      viewCount: properties.viewCount,
      favoriteCount: sql<number>`COALESCE(${favCountSub.cnt}, 0)`.as(
        "favoriteCount"
      ),
      dealPrice: properties.dealPrice,
      inquiryCount: sql<number>`COALESCE(${inquiryCountSub.inquiryCnt}, 0)`.as(
        "inquiryCount"
      ),
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      estimatedYield: properties.estimatedYield,
      landArea: properties.landArea,
      buildingArea: properties.buildingArea,
      transport: properties.transport,
      landCategory: properties.landCategory,
      rights: properties.rights,
      structure: properties.structure,
      buildingAge: properties.buildingAge,
      zoning: properties.zoning,
      fireProtection: properties.fireProtection,
      access: properties.access,
      remarks: properties.remarks,
      transactionFlow: properties.transactionFlow,
      negotiation: properties.negotiation,
      comment: properties.comment,
      heightDistrict: properties.heightDistrict,
      otherRestrictions: properties.otherRestrictions,
      socialIntroduction: properties.socialIntroduction,
      faqs: properties.faqs,
      files: properties.files,
      deleted: properties.deleted,
      ownerDeletedAt: properties.ownerDeletedAt,
      published: properties.published,
      publishedAt: properties.publishedAt,
      scheduledPublishAt: properties.scheduledPublishAt,
      scheduleCronTaskUid: properties.scheduleCronTaskUid,
      scheduledPublishNotify: properties.scheduledPublishNotify,
      scheduledPublishCreatedAt: properties.scheduledPublishCreatedAt,
      visibilityScope: properties.visibilityScope,
      proposalTargetUserId: properties.proposalTargetUserId,
      proposalRequestId: properties.proposalRequestId,
      externalListingConsent: properties.externalListingConsent,
      externalPriceVisible: properties.externalPriceVisible,
      externalListingConsentedAt: properties.externalListingConsentedAt,
      proposalRequestTitle: propertySearchRequests.title,
      lineNotifiedAt: properties.lineNotifiedAt,
      createdAt: properties.createdAt,
      updatedAt: properties.updatedAt,
      userName: users.name,
      userCompany: users.company,
      userLogo: users.logoBase64,
      userLicense: users.license,
      userPhone: users.phone,
      userFax: users.fax,
      userUrl: users.url,
      userEmail: users.email,
      userVerified:
        sql<number>`CASE WHEN ${users.verified} = 1 AND ${users.businessCardBase64} IS NOT NULL THEN 1 ELSE 0 END`.as(
          "userVerified"
        ),
      showCompany: users.showCompany,
      showPhone: users.showPhone,
      showFax: users.showFax,
      showUrl: users.showUrl,
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .leftJoin(favCountSub, eq(properties.id, favCountSub.propertyId))
    .leftJoin(
      propertySearchRequests,
      eq(properties.proposalRequestId, propertySearchRequests.id)
    )
    .leftJoin(inquiryCountSub, eq(properties.id, inquiryCountSub.propertyId))
    .where(eq(properties.id, id))
    .limit(1);
  if (!result[0]) return null;
  const attentionCounts = getRecentPropertyAttentionCounts();
  return withRecentAttention(result[0], attentionCounts);
}

export async function createProperty(
  data: Omit<InsertProperty, "id" | "createdAt" | "updatedAt">
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  try {
    const result = await db.insert(properties).values(data);
    const insertId = result[0].insertId;
    return getPropertyById(insertId);
  } catch (e: any) {
    // drizzle wraps the error — actual MySQL error is in e.cause
    const mysqlMsg =
      e?.cause?.message ?? e?.cause?.sqlMessage ?? e?.message ?? String(e);
    const mysqlCode = e?.cause?.code ?? e?.cause?.errno ?? "";
    console.error(`[createProperty] MySQL error [${mysqlCode}]: ${mysqlMsg}`);
    throw new Error(`物件登録失敗 [${mysqlCode}]: ${mysqlMsg}`);
  }
}

export async function getPropertySearchRequestForLimitedProposal(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({
      id: propertySearchRequests.id,
      userId: propertySearchRequests.userId,
      status: propertySearchRequests.status,
      expiresAt: propertySearchRequests.expiresAt,
    })
    .from(propertySearchRequests)
    .where(eq(propertySearchRequests.id, id))
    .limit(1);
  const request = rows[0];
  if (
    !request ||
    !["active", "negotiating"].includes(request.status) ||
    new Date(request.expiresAt) <= new Date()
  )
    return null;
  return request;
}

export async function setPropertyPublished(id: number, published: 0 | 1) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(properties)
    .set({
      published,
      ...(published === 1
        ? { publishedAt: sql`COALESCE(${properties.publishedAt}, CURRENT_TIMESTAMP)` }
        : {}),
    })
    .where(eq(properties.id, id));
}

export async function setPropertyPublishSchedule(
  id: number,
  scheduledPublishAt: Date | null,
  scheduleCronTaskUid: string | null,
  scheduledPublishNotify: boolean | number = true
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(properties)
    .set({
      published: 0,
      publishedAt: null,
      scheduledPublishAt,
      scheduleCronTaskUid,
      scheduledPublishNotify:
        typeof scheduledPublishNotify === "number"
          ? scheduledPublishNotify
          : scheduledPublishNotify
            ? 1
            : 0,
      scheduledPublishCreatedAt: scheduledPublishAt ? new Date() : null,
    })
    .where(eq(properties.id, id));
}

export async function getPropertyByScheduleTaskUid(taskUid: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(properties)
    .where(eq(properties.scheduleCronTaskUid, taskUid))
    .limit(1);
  return rows[0] ?? null;
}

export async function getDueScheduledProperties() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(properties).where(and(
    eq(properties.published, 0),
    eq(properties.deleted, 0),
    sql`${properties.scheduledPublishCreatedAt} IS NOT NULL`,
    lte(properties.scheduledPublishAt, new Date())
  ));
}

export async function claimScheduledPropertyPublish(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result: any = await db.update(properties).set({
    published: 1,
    publishedAt: new Date(),
    scheduledPublishAt: null,
    scheduleCronTaskUid: null,
    scheduledPublishNotify: 1,
    scheduledPublishCreatedAt: null,
  }).where(and(
    eq(properties.id, id),
    eq(properties.published, 0),
    sql`${properties.scheduledPublishCreatedAt} IS NOT NULL`,
    lte(properties.scheduledPublishAt, new Date())
  ));
  return Number(result?.[0]?.affectedRows ?? result?.affectedRows ?? 0) === 1;
}

export async function claimScheduledPropertyPublishNow(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result: any = await db.update(properties).set({
    published: 1,
    publishedAt: new Date(),
    scheduledPublishAt: null,
    scheduleCronTaskUid: null,
    scheduledPublishNotify: 1,
    scheduledPublishCreatedAt: null,
  }).where(and(
    eq(properties.id, id),
    eq(properties.published, 0),
    sql`${properties.scheduledPublishCreatedAt} IS NOT NULL`
  ));
  return Number(result?.[0]?.affectedRows ?? result?.affectedRows ?? 0) === 1;
}

export async function completeScheduledPropertyPublish(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(properties)
    .set({
      published: 1,
      publishedAt: new Date(),
      scheduledPublishAt: null,
      scheduleCronTaskUid: null,
      scheduledPublishNotify: 1,
      scheduledPublishCreatedAt: null,
    })
    .where(and(eq(properties.id, id), eq(properties.published, 0)));
}

export async function updateProperty(
  id: number,
  data: Partial<InsertProperty>
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Record the transition atomically; ordinary edits must not restart retention.
  const values: Record<string, any> = { ...data };
  if (data.status === "sold") {
    values.soldAt = sql`COALESCE(${properties.soldAt}, UTC_TIMESTAMP())`;
  } else if (data.status) {
    values.soldAt = null;
  }
  await db.update(properties).set(values).where(eq(properties.id, id));
  return getPropertyById(id);
}

export async function setPropertyExternalListingConsent(
  id: number,
  consent: boolean
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(properties)
    .set(
      consent
        ? {
            externalListingConsent: 1,
            externalListingConsentedAt: new Date(),
            externalListingConsentVersion: EXTERNAL_LISTING_CONSENT_VERSION,
          }
        : {
            externalListingConsent: 0,
            externalPriceVisible: 0,
            externalListingConsentedAt: null,
            externalListingConsentVersion: null,
          }
    )
    .where(eq(properties.id, id));
  invalidatePublicHighlights();
}

export async function findPublishedDuplicateProperty(
  candidate: DuplicatePropertyCandidate,
  excludeId?: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      lotNumber: properties.lotNumber,
      type: properties.type,
      landArea: properties.landArea,
      buildingArea: properties.buildingArea,
    })
    .from(properties)
    .where(
      and(
        eq(properties.published, 1),
        eq(properties.deleted, 0),
        ne(properties.status, "sold")
      )
    );
  return rows.find(
    property => property.id !== excludeId && isDuplicateProperty(candidate, property)
  ) ?? null;
}

export async function setPropertyExternalPriceVisible(id: number, visible: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(properties).set({ externalPriceVisible: visible ? 1 : 0 }).where(eq(properties.id, id));
}

export async function deleteProperty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(properties).set({ deleted: 1 }).where(eq(properties.id, id));
}

export async function restoreProperty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(properties)
    .set({ deleted: 0, ownerDeletedAt: null })
    .where(eq(properties.id, id));
}

export async function hardDeleteProperty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  // 物件名をスナップショットとして保存（DM一覧での表示用）
  const prop = await getPropertyById(id);
  if (prop) {
    await db.execute(
      sql`INSERT INTO property_name_snapshots (propertyId, name) VALUES (${id}, ${prop.name}) ON DUPLICATE KEY UPDATE name = ${prop.name}`
    );
  }

  await db.delete(favorites).where(eq(favorites.propertyId, id));
  await db.delete(messages).where(eq(messages.propertyId, id));
  // 添付本体はDBにBase64で保存されているため、物件本体と同時に削除する。
  await db.delete(propertyFiles).where(eq(propertyFiles.propertyId, id));
  await db.delete(properties).where(eq(properties.id, id));
  // directMessages はDMスレッドを残すため削除しない
}

export async function getDmPartnersForProperty(
  propertyId: number,
  ownerId: number
): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
    })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const partnerIds = new Set<number>();
  for (const row of rows) {
    if (row.senderId !== ownerId) partnerIds.add(row.senderId);
    if (row.receiverId !== ownerId) partnerIds.add(row.receiverId);
  }
  return [...partnerIds];
}

export async function ownerDeleteProperty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // 30日間は写真・資料を含む物件データを保持し、登録者が復元できるようにする。
  await db
    .update(properties)
    .set({ deleted: 1, ownerDeletedAt: new Date() })
    .where(eq(properties.id, id));
}

export async function purgeExpiredSoldPropertyFiles(now = new Date()) {
  // This guard also protects startup/manual invocations before the announced date.
  if (!isSoldPolicyActive(now)) return 0;
  const db = await getDb();
  if (!db) return 0;
  const expiry = new Date(now.getTime() - SOLD_RETENTION_MS);
  const eligible = and(
    eq(properties.status, "sold"),
    lte(properties.soldAt, expiry),
    sql`(${properties.files} IS NOT NULL OR EXISTS
      (SELECT 1 FROM property_files f WHERE f.propertyId = ${properties.id}))`,
  );
  const candidates = await db.select({ id: properties.id }).from(properties)
    .where(eligible).limit(50);
  let cleaned = 0;
  for (const property of candidates) {
    await db.transaction(async tx => {
      const current = await tx.select({ id: properties.id }).from(properties)
        .where(and(eq(properties.id, property.id), eligible)).for("update");
      if (!current.length) return;
      await tx.delete(propertyFiles).where(eq(propertyFiles.propertyId, property.id));
      await tx.update(properties).set({ files: null }).where(eq(properties.id, property.id));
      cleaned++;
    });
  }
  return cleaned;
}

export async function purgeExpiredOwnerDeletedProperties() {
  const db = await getDb();
  if (!db) return 0;
  const expiry = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const expired = await db
    .select({ id: properties.id })
    .from(properties)
    .where(
      and(eq(properties.deleted, 1), lt(properties.ownerDeletedAt, expiry),
        isSoldPolicyActive() ? undefined : ne(properties.status, "sold"))
    );
  // 削除操作から30日を過ぎた物件は写真・添付ファイルだけを削除する。
  // 物件概要と問い合わせ履歴はマーケティングデータとして活用するため保持する。
  for (const property of expired) {
    await db
      .delete(propertyFiles)
      .where(eq(propertyFiles.propertyId, property.id));
    await db
      .update(properties)
      .set({ files: null })
      .where(eq(properties.id, property.id));
  }
  return expired.length;
}

export async function listAllPropertiesAdmin() {
  const db = await getDb();
  if (!db) return [];
  const viewCountSub = db
    .select({
      propertyId: propertyViewEvents.propertyId,
      uniqueViewers:
        sql<number>`COUNT(DISTINCT ${propertyViewEvents.userId})`.as(
          "uniqueViewers"
        ),
    })
    .from(propertyViewEvents)
    .groupBy(propertyViewEvents.propertyId)
    .as("admin_view_count");
  const inquiryCountSub = db
    .select({
      propertyId: directMessages.propertyId,
      inquiryCnt: sql<number>`COUNT(DISTINCT ${directMessages.senderId})`.as(
        "inquiryCnt"
      ),
    })
    .from(directMessages)
    .innerJoin(properties, eq(directMessages.propertyId, properties.id))
    .where(sql`${directMessages.senderId} != ${properties.userId}`)
    .groupBy(directMessages.propertyId)
    .as("admin_inquiry_count");
  return db
    .select({
      id: properties.id,
      userId: properties.userId,
      name: properties.name,
      address: properties.address,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      deleted: properties.deleted,
      published: properties.published,
      publishedAt: properties.publishedAt,
      scheduledPublishAt: properties.scheduledPublishAt,
      scheduledPublishNotify: properties.scheduledPublishNotify,
      externalListingConsent: properties.externalListingConsent,
      externalPriceVisible: properties.externalPriceVisible,
      externalListingConsentedAt: properties.externalListingConsentedAt,
      viewCount: properties.viewCount,
      uniqueViewerCount:
        sql<number>`COALESCE(${viewCountSub.uniqueViewers}, 0)`.as(
          "uniqueViewerCount"
        ),
      inquiryCount: sql<number>`COALESCE(${inquiryCountSub.inquiryCnt}, 0)`.as(
        "inquiryCount"
      ),
      createdAt: properties.createdAt,
      userName: users.name,
      userCompany: users.company,
      userEmail: users.email,
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .leftJoin(viewCountSub, eq(properties.id, viewCountSub.propertyId))
    .leftJoin(inquiryCountSub, eq(properties.id, inquiryCountSub.propertyId))
    .orderBy(desc(properties.createdAt));
}

export async function getMyProperties(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const inquiryCountSub = db
    .select({
      propertyId: directMessages.propertyId,
      inquiryCnt: sql<number>`COUNT(DISTINCT ${directMessages.senderId})`.as(
        "inquiryCnt"
      ),
    })
    .from(directMessages)
    .innerJoin(properties, eq(directMessages.propertyId, properties.id))
    .where(sql`${directMessages.senderId} != ${properties.userId}`)
    .groupBy(directMessages.propertyId)
    .as("inquiry_count");
  return db
    .select({
      id: properties.id,
      userId: properties.userId,
      name: properties.name,
      address: properties.address,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      landArea: properties.landArea,
      buildingArea: properties.buildingArea,
      visibilityScope: properties.visibilityScope,
      proposalRequestId: properties.proposalRequestId,
      proposalRequestTitle: propertySearchRequests.title,
      published: properties.published,
      viewCount: properties.viewCount,
      inquiryCount: sql<number>`COALESCE(${inquiryCountSub.inquiryCnt}, 0)`.as(
        "inquiryCount"
      ),
      publishedAt: properties.publishedAt,
      scheduledPublishAt: properties.scheduledPublishAt,
      createdAt: properties.createdAt,
    })
    .from(properties)
    .leftJoin(inquiryCountSub, eq(properties.id, inquiryCountSub.propertyId))
    .leftJoin(
      propertySearchRequests,
      eq(properties.proposalRequestId, propertySearchRequests.id)
    )
    .where(and(eq(properties.userId, userId), eq(properties.deleted, 0)))
    .orderBy(desc(properties.createdAt));
}

export async function getDeletedPropertiesByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  await purgeExpiredOwnerDeletedProperties();
  const visibleUntil = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  return db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      ownerDeletedAt: properties.ownerDeletedAt,
      createdAt: properties.createdAt,
    })
    .from(properties)
    .where(
      and(
        eq(properties.userId, userId),
        eq(properties.deleted, 1),
        gte(properties.ownerDeletedAt, visibleUntil)
      )
    )
    .orderBy(desc(properties.updatedAt));
}

export async function saveLineUserId(userId: number, lineUserId: string) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ lineUserId }).where(eq(users.id, userId));
}

export async function getLineUserIdByUserId(
  userId: number
): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ lineUserId: users.lineUserId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0]?.lineUserId ?? null;
}

export async function markPropertyRead(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .insert(propertyReads)
    .values({ userId, propertyId })
    .onDuplicateKeyUpdate({ set: { readAt: new Date() } });
}

export async function getReadPropertyIds(userId: number): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ propertyId: propertyReads.propertyId })
    .from(propertyReads)
    .where(eq(propertyReads.userId, userId));
  return rows.map(r => r.propertyId);
}

export async function setUserVerified(id: number, verified: boolean) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ verified: verified ? 1 : 0 })
    .where(eq(users.id, id));
}

export async function setUserRole(id: number, role: "user" | "management") {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role }).where(eq(users.id, id));
}

export async function updateUserBusinessCard(
  id: number,
  businessCardBase64: string | null
) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ businessCardBase64 }).where(eq(users.id, id));
}

export async function updateUserLogo(id: number, logoBase64: string | null) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(users).set({ logoBase64 }).where(eq(users.id, id));
}

// ---- Property Files ----

export async function listPropertyFiles(propertyId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: propertyFiles.id,
      name: propertyFiles.name,
      size: propertyFiles.size,
      category: propertyFiles.category,
      visible: propertyFiles.visible,
      createdAt: propertyFiles.createdAt,
    })
    .from(propertyFiles)
    .where(eq(propertyFiles.propertyId, propertyId))
    .orderBy(propertyFiles.createdAt);
}

export async function getPropertyFileContent(fileId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(propertyFiles)
    .where(eq(propertyFiles.id, fileId))
    .limit(1);
  return result[0] ?? null;
}

export async function addPropertyFile(data: {
  propertyId: number;
  name: string;
  size: number;
  contentBase64: string;
  category?: string;
  visible?: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { visible, ...rest } = data;
  await db.insert(propertyFiles).values({
    ...rest,
    category: (data.category === "photo" ? "photo" : "document") as
      | "document"
      | "photo",
    visible: visible === false ? 0 : 1,
  });
}

export async function deletePropertyFile(fileId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(propertyFiles).where(eq(propertyFiles.id, fileId));
}

export async function markPropertyLineNotified(propertyId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(properties)
    .set({ lineNotifiedAt: new Date() })
    .where(eq(properties.id, propertyId));
}

export async function setPropertyFileVisibility(
  fileId: number,
  visible: boolean
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(propertyFiles)
    .set({ visible: visible ? 1 : 0 })
    .where(eq(propertyFiles.id, fileId));
}

export async function createExternalFileShare(data: {
  propertyId: number;
  fileId: number;
  fileIdsJson: string;
  ownerId: number;
  recipientEmail?: string | null;
  tokenHash: string;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(externalFileShares).values(data);
  const rows = await db
    .select({ id: externalFileShares.id })
    .from(externalFileShares)
    .where(eq(externalFileShares.tokenHash, data.tokenHash))
    .limit(1);
  return rows[0]?.id;
}

export async function listExternalFileShares(ownerId: number, propertyId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: externalFileShares.id,
      fileId: externalFileShares.fileId,
      fileIdsJson: externalFileShares.fileIdsJson,
      recipientEmail: externalFileShares.recipientEmail,
      expiresAt: externalFileShares.expiresAt,
      revokedAt: externalFileShares.revokedAt,
      viewCount: externalFileShares.viewCount,
      lastViewedAt: externalFileShares.lastViewedAt,
      createdAt: externalFileShares.createdAt,
    })
    .from(externalFileShares)
    .where(
      and(
        eq(externalFileShares.ownerId, ownerId),
        eq(externalFileShares.propertyId, propertyId)
      )
    )
    .orderBy(desc(externalFileShares.createdAt))
    .limit(30);
  if (!rows.length) return [];
  const fileIds = [...new Set(rows.flatMap(row => {
    try { return JSON.parse(row.fileIdsJson) as number[]; } catch { return [row.fileId]; }
  }))];
  const sharedFiles = fileIds.length ? await db
    .select({ id: propertyFiles.id, name: propertyFiles.name })
    .from(propertyFiles)
    .where(inArray(propertyFiles.id, fileIds)) : [];
  const accesses = await db
    .select({
      shareId: externalFileShareAccesses.shareId,
      email: externalFileShareAccesses.email,
      acceptedAt: externalFileShareAccesses.acceptedAt,
      lastAccessedAt: externalFileShareAccesses.lastAccessedAt,
      accessCount: externalFileShareAccesses.accessCount,
    })
    .from(externalFileShareAccesses)
    .where(inArray(externalFileShareAccesses.shareId, rows.map(row => row.id)))
    .orderBy(desc(externalFileShareAccesses.acceptedAt));
  return rows.map(row => ({
    ...row,
    files: (() => {
      let ids: number[];
      try { ids = JSON.parse(row.fileIdsJson); } catch { ids = [row.fileId]; }
      return ids.map(id => sharedFiles.find(file => file.id === id)).filter(Boolean);
    })(),
    accesses: accesses.filter(access => access.shareId === row.id),
  }));
}

export async function revokeExternalFileShare(ownerId: number, shareId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(externalFileShares)
    .set({ revokedAt: new Date() })
    .where(and(eq(externalFileShares.id, shareId), eq(externalFileShares.ownerId, ownerId)));
}

export async function getExternalFileShare(tokenHash: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({
      id: externalFileShares.id,
      propertyId: externalFileShares.propertyId,
      fileId: externalFileShares.fileId,
      fileIdsJson: externalFileShares.fileIdsJson,
      ownerId: externalFileShares.ownerId,
      recipientEmail: externalFileShares.recipientEmail,
      expiresAt: externalFileShares.expiresAt,
      revokedAt: externalFileShares.revokedAt,
      fileName: propertyFiles.name,
      fileSize: propertyFiles.size,
      fileContentBase64: propertyFiles.contentBase64,
      fileCategory: propertyFiles.category,
      propertyName: properties.name,
      propertyStatus: properties.status,
      propertyDeleted: properties.deleted,
    })
    .from(externalFileShares)
    .innerJoin(propertyFiles, eq(propertyFiles.id, externalFileShares.fileId))
    .innerJoin(properties, eq(properties.id, externalFileShares.propertyId))
    .where(eq(externalFileShares.tokenHash, tokenHash))
    .limit(1);
  const share = rows[0];
  if (!share || !isExternalFileShareAvailable(share)) return null;
  let fileIds: number[];
  try { fileIds = JSON.parse(share.fileIdsJson); } catch { fileIds = [share.fileId]; }
  if (!Array.isArray(fileIds) || !fileIds.length) fileIds = [share.fileId];
  const files = await db
    .select({ id: propertyFiles.id, name: propertyFiles.name, size: propertyFiles.size, contentBase64: propertyFiles.contentBase64, category: propertyFiles.category })
    .from(propertyFiles)
    .where(and(inArray(propertyFiles.id, fileIds), eq(propertyFiles.propertyId, share.propertyId), eq(propertyFiles.category, "document")));
  if (!files.length) return null;
  return { ...share, files };
}

export async function recordExternalFileShareView(shareId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(externalFileShares)
    .set({
      viewCount: sql`${externalFileShares.viewCount} + 1`,
      lastViewedAt: new Date(),
    })
    .where(eq(externalFileShares.id, shareId));
}

export async function createExternalFileShareAccess(data: {
  shareId: number;
  email: string;
  accessTokenHash: string;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(externalFileShareAccesses).values(data);
}

export async function getExternalFileShareAccess(shareId: number, accessTokenHash: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({
      id: externalFileShareAccesses.id,
      expiresAt: externalFileShareAccesses.expiresAt,
    })
    .from(externalFileShareAccesses)
    .where(
      and(
        eq(externalFileShareAccesses.shareId, shareId),
        eq(externalFileShareAccesses.accessTokenHash, accessTokenHash)
      )
    )
    .limit(1);
  const access = rows[0];
  if (!access || new Date(access.expiresAt).getTime() <= Date.now()) return null;
  return access;
}

export async function recordExternalFileShareAccess(accessId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(externalFileShareAccesses)
    .set({
      accessCount: sql`${externalFileShareAccesses.accessCount} + 1`,
      lastAccessedAt: new Date(),
    })
    .where(eq(externalFileShareAccesses.id, accessId));
}

// ---- Property Memos ----

export async function getMemo(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(propertyMemos)
    .where(
      and(
        eq(propertyMemos.userId, userId),
        eq(propertyMemos.propertyId, propertyId)
      )
    )
    .limit(1);
  return result[0] ?? null;
}

export async function saveMemo(
  userId: number,
  propertyId: number,
  content: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getMemo(userId, propertyId);
  if (existing) {
    await db
      .update(propertyMemos)
      .set({ content })
      .where(eq(propertyMemos.id, existing.id));
  } else {
    await db.insert(propertyMemos).values({ userId, propertyId, content });
  }
}

export async function deleteMemo(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .delete(propertyMemos)
    .where(
      and(
        eq(propertyMemos.userId, userId),
        eq(propertyMemos.propertyId, propertyId)
      )
    );
}

export async function getMemoPropertyIds(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({ propertyId: propertyMemos.propertyId })
    .from(propertyMemos)
    .innerJoin(properties, eq(propertyMemos.propertyId, properties.id))
    .where(
      and(
        eq(propertyMemos.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM property_exclusions pe WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId})`
      )
    );
  return result.map(r => r.propertyId);
}

export async function getAllMemos(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      propertyId: propertyMemos.propertyId,
      content: propertyMemos.content,
    })
    .from(propertyMemos)
    .innerJoin(properties, eq(propertyMemos.propertyId, properties.id))
    .where(
      and(
        eq(propertyMemos.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM property_exclusions pe WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId})`
      )
    );
}

// ---- Favorites ----

export async function getFavoritesByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: favorites.id,
      propertyId: favorites.propertyId,
      createdAt: favorites.createdAt,
      propertyName: properties.name,
      propertyAddress: properties.address,
      propertyType: properties.type,
      propertyStatus: properties.status,
      propertyPrice: properties.price,
    })
    .from(favorites)
    .leftJoin(properties, eq(favorites.propertyId, properties.id))
    .where(
      and(
        eq(favorites.userId, userId),
        ne(properties.userId, userId),
        sql`NOT EXISTS (
        SELECT 1 FROM property_exclusions pe
        WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId}
      )`
      )
    )
    .orderBy(desc(favorites.createdAt));
}

export async function getFavoritePropertyIds(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({ propertyId: favorites.propertyId })
    .from(favorites)
    .innerJoin(properties, eq(favorites.propertyId, properties.id))
    .where(
      and(
        eq(favorites.userId, userId),
        ne(properties.userId, userId),
        sql`NOT EXISTS (
        SELECT 1 FROM property_exclusions pe
        WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId}
      )`
      )
    );
  return result.map(r => r.propertyId);
}

export async function toggleFavorite(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const target = await db
    .select({ userId: properties.userId })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (!target.length) throw new Error("物件が見つかりません");
  if (target[0].userId === userId)
    throw new Error("自社物件はお気に入りに追加できません");
  const existing = await db
    .select()
    .from(favorites)
    .where(
      and(eq(favorites.userId, userId), eq(favorites.propertyId, propertyId))
    )
    .limit(1);
  if (existing.length > 0) {
    await db.delete(favorites).where(eq(favorites.id, existing[0].id));
    return { favorited: false };
  } else {
    await db.insert(favorites).values({ userId, propertyId });
    return { favorited: true };
  }
}

export async function getChatPropertiesByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const chatPropertyIds = await db
    .select({ propertyId: messages.propertyId })
    .from(messages)
    .where(eq(messages.userId, userId))
    .groupBy(messages.propertyId);

  if (chatPropertyIds.length === 0) return [];

  const ids = chatPropertyIds.map(r => r.propertyId);
  return db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      type: properties.type,
      status: properties.status,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
    })
    .from(properties)
    .where(
      sql`${properties.id} IN (${sql.join(
        ids.map(id => sql`${id}`),
        sql`, `
      )})`
    );
}

// ---- Messages ----

export async function getMessagesByPropertyId(propertyId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: messages.id,
      propertyId: messages.propertyId,
      userId: messages.userId,
      content: messages.content,
      attachment: messages.attachment,
      type: messages.type,
      createdAt: messages.createdAt,
      userName: users.name,
      userCompany: users.company,
    })
    .from(messages)
    .leftJoin(users, eq(messages.userId, users.id))
    .where(eq(messages.propertyId, propertyId))
    .orderBy(messages.createdAt);
}

export async function deleteMessage(messageId: number, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .delete(messages)
    .where(and(eq(messages.id, messageId), eq(messages.userId, userId)));
}

export async function createMessage(data: {
  propertyId: number;
  userId: number;
  content: string;
  attachment?: string | null;
  type?: "message" | "announcement" | "system";
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(messages).values({
    propertyId: data.propertyId,
    userId: data.userId,
    content: data.content,
    attachment: data.attachment ?? null,
    type: data.type ?? "message",
  });
}

export async function getAllChatRooms() {
  const db = await getDb();
  if (!db) return [];

  const rooms = await db
    .select({
      propertyId: messages.propertyId,
      lastMessageAt: sql<Date>`MAX(${messages.createdAt})`,
      messageCount: count(),
    })
    .from(messages)
    .groupBy(messages.propertyId)
    .orderBy(desc(sql`MAX(${messages.createdAt})`));

  if (rooms.length === 0) return [];

  const propertyIds = rooms.map(r => r.propertyId);
  const props = await db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      status: properties.status,
      deleted: properties.deleted,
      userName: users.name,
      userCompany: users.company,
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .where(
      sql`${properties.id} IN (${sql.join(
        propertyIds.map(id => sql`${id}`),
        sql`, `
      )})`
    );

  return rooms.map(room => {
    const prop = props.find(p => p.id === room.propertyId);
    return {
      propertyId: room.propertyId,
      propertyName: prop?.name ?? "不明",
      propertyAddress: prop?.address ?? "",
      propertyStatus: prop?.status ?? "available",
      propertyDeleted: prop?.deleted === 1,
      ownerName: prop?.userName ?? null,
      ownerCompany: prop?.userCompany ?? null,
      messageCount: room.messageCount,
      lastMessageAt: room.lastMessageAt,
    };
  });
}

export async function getChatRooms(userId: number) {
  const db = await getDb();
  if (!db) return [];

  const myPropertyIds = await db
    .select({ propertyId: messages.propertyId })
    .from(messages)
    .where(eq(messages.userId, userId))
    .groupBy(messages.propertyId);

  if (myPropertyIds.length === 0) return [];

  const myIds = myPropertyIds.map(r => r.propertyId);

  const rooms = await db
    .select({
      propertyId: messages.propertyId,
      lastMessageAt: sql<Date>`MAX(${messages.createdAt})`,
      messageCount: count(),
    })
    .from(messages)
    .where(
      sql`${messages.propertyId} IN (${sql.join(
        myIds.map(id => sql`${id}`),
        sql`, `
      )})`
    )
    .groupBy(messages.propertyId)
    .orderBy(desc(sql`MAX(${messages.createdAt})`));

  if (rooms.length === 0) return [];

  const propertyIds = rooms.map(r => r.propertyId);
  const props = await db
    .select({
      id: properties.id,
      name: properties.name,
      address: properties.address,
      status: properties.status,
      deleted: properties.deleted,
      userName: users.name,
      userCompany: users.company,
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .where(
      sql`${properties.id} IN (${sql.join(
        propertyIds.map(id => sql`${id}`),
        sql`, `
      )})`
    );

  return rooms.map(room => {
    const prop = props.find(p => p.id === room.propertyId);
    return {
      propertyId: room.propertyId,
      propertyName: prop?.name ?? "不明",
      propertyAddress: prop?.address ?? "",
      propertyStatus: prop?.status ?? "available",
      propertyDeleted: prop?.deleted === 1,
      ownerName: prop?.userName ?? null,
      ownerCompany: prop?.userCompany ?? null,
      messageCount: room.messageCount,
      lastMessageAt: room.lastMessageAt,
    };
  });
}

export async function exitChat(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db
    .select()
    .from(chatExits)
    .where(
      and(eq(chatExits.userId, userId), eq(chatExits.propertyId, propertyId))
    )
    .limit(1);
  if (existing.length === 0) {
    await db.insert(chatExits).values({ userId, propertyId });
  }
}

export async function rejoinChat(userId: number, propertyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .delete(chatExits)
    .where(
      and(eq(chatExits.userId, userId), eq(chatExits.propertyId, propertyId))
    );
}

export async function getExitedChatIds(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({ propertyId: chatExits.propertyId })
    .from(chatExits)
    .where(eq(chatExits.userId, userId));
  return result.map(r => r.propertyId);
}

export async function exitDm(
  userId: number,
  partnerId: number,
  dmPropertyId: number | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const condition = dmPropertyId
    ? and(
        eq(chatExits.userId, userId),
        eq(chatExits.dmPartnerId, partnerId),
        eq(chatExits.dmPropertyId, dmPropertyId)
      )
    : and(
        eq(chatExits.userId, userId),
        eq(chatExits.dmPartnerId, partnerId),
        sql`${chatExits.dmPropertyId} IS NULL`
      );
  const existing = await db.select().from(chatExits).where(condition!).limit(1);
  if (existing.length === 0) {
    await db
      .insert(chatExits)
      .values({ userId, dmPartnerId: partnerId, dmPropertyId });
  }
}

export async function rejoinDm(
  userId: number,
  partnerId: number,
  dmPropertyId: number | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const condition = dmPropertyId
    ? and(
        eq(chatExits.userId, userId),
        eq(chatExits.dmPartnerId, partnerId),
        eq(chatExits.dmPropertyId, dmPropertyId)
      )
    : and(
        eq(chatExits.userId, userId),
        eq(chatExits.dmPartnerId, partnerId),
        sql`${chatExits.dmPropertyId} IS NULL`
      );
  await db.delete(chatExits).where(condition!);
}

export async function getExitedDmKeys(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({
      dmPartnerId: chatExits.dmPartnerId,
      dmPropertyId: chatExits.dmPropertyId,
    })
    .from(chatExits)
    .where(
      and(
        eq(chatExits.userId, userId),
        sql`${chatExits.dmPartnerId} IS NOT NULL`
      )
    );
  return result.map(r => `${r.dmPartnerId}-${r.dmPropertyId ?? 0}`);
}

export async function getChatParticipants(propertyId: number) {
  const db = await getDb();
  if (!db) return [];
  const participantIds = await db
    .select({ userId: messages.userId })
    .from(messages)
    .where(eq(messages.propertyId, propertyId))
    .groupBy(messages.userId);

  if (participantIds.length === 0) return [];

  const ids = participantIds.map(r => r.userId);
  return db
    .select({ id: users.id, name: users.name, company: users.company })
    .from(users)
    .where(
      sql`${users.id} IN (${sql.join(
        ids.map(id => sql`${id}`),
        sql`, `
      )})`
    );
}

// ---- Direct Messages ----

export async function getDirectMessages(
  userId1: number,
  userId2: number,
  propertyId: number | null
) {
  const db = await getDb();
  if (!db) return [];
  const partnerCondition = or(
    and(
      eq(directMessages.senderId, userId1),
      eq(directMessages.receiverId, userId2)
    ),
    and(
      eq(directMessages.senderId, userId2),
      eq(directMessages.receiverId, userId1)
    )
  );
  const condition = propertyId
    ? and(partnerCondition, eq(directMessages.propertyId, propertyId))
    : and(
        partnerCondition,
        or(
          sql`${directMessages.propertyId} IS NULL`,
          eq(directMessages.propertyId, 0)
        )
      );
  const rows = await db
    .select({
      id: directMessages.id,
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
      content: directMessages.content,
      createdAt: directMessages.createdAt,
      senderName: users.name,
    })
    .from(directMessages)
    .leftJoin(users, eq(directMessages.senderId, users.id))
    .where(condition!)
    .orderBy(directMessages.createdAt);
  if (!rows.length) return [];
  const attachments = await db.select({
    id: dmAttachments.id, messageId: dmAttachments.messageId, fileName: dmAttachments.fileName,
    mimeType: dmAttachments.mimeType, size: dmAttachments.size, expiresAt: dmAttachments.expiresAt,
    deletedAt: dmAttachments.deletedAt,
  }).from(dmAttachments).where(inArray(dmAttachments.messageId, rows.map(row => row.id)));
  const byMessage = new Map<number, typeof attachments>();
  for (const attachment of attachments) {
    const list = byMessage.get(attachment.messageId) ?? [];
    list.push(attachment);
    byMessage.set(attachment.messageId, list);
  }
  const reactions = await db
    .select({
      messageId: dmMessageReactions.messageId,
      userId: dmMessageReactions.userId,
      reaction: dmMessageReactions.reaction,
    })
    .from(dmMessageReactions)
    .where(inArray(dmMessageReactions.messageId, rows.map(row => row.id)));
  const reactionsByMessage = new Map<number, typeof reactions>();
  for (const reaction of reactions) {
    const list = reactionsByMessage.get(reaction.messageId) ?? [];
    list.push(reaction);
    reactionsByMessage.set(reaction.messageId, list);
  }
  return rows.map(row => ({
    ...row,
    attachments: byMessage.get(row.id) ?? [],
    reactions: reactionsByMessage.get(row.id) ?? [],
  }));
}

const publicSnsWhere = and(
  eq(properties.deleted, 0),
  eq(properties.published, 1),
  eq(properties.visibilityScope, "public"),
  ne(properties.status, "sold"),
  eq(properties.externalListingConsent, 1)
);

const publicSnsFields = {
  id: properties.id,
  name: properties.name,
  address: properties.address,
  type: properties.type,
  price: properties.price,
  priceNegotiable: properties.priceNegotiable,
  externalPriceVisible: properties.externalPriceVisible,
  estimatedYield: properties.estimatedYield,
  landArea: properties.landArea,
  buildingArea: properties.buildingArea,
  structure: properties.structure,
  buildingAge: properties.buildingAge,
  transport: properties.transport,
  zoning: properties.zoning,
  socialIntroduction: properties.socialIntroduction,
  publishedAt: properties.publishedAt,
};

export async function getPublicSnsProperties() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select(publicSnsFields)
    .from(properties)
    .where(publicSnsWhere)
    .orderBy(desc(properties.publishedAt), desc(properties.createdAt))
    .limit(100);
  if (rows.length === 0) return [];
  const files = await db
    .select({ propertyId: propertyFiles.propertyId, name: propertyFiles.name, category: propertyFiles.category })
    .from(propertyFiles)
    .where(
      and(
        inArray(propertyFiles.propertyId, rows.map(row => row.id)),
        eq(propertyFiles.category, "document"),
        eq(propertyFiles.visible, 1)
      )
    )
    .orderBy(propertyFiles.createdAt);
  const attentionCounts = await getRecentPropertyAttentionCountsForPublicPage();
  return rows.map(({ address, ...row }) => ({
    ...row,
    price: row.externalPriceVisible === 1 ? row.price : null,
    priceNegotiable: row.externalPriceVisible === 1 ? row.priceNegotiable : 0,
    name: buildPublicPropertyTitle({ address, type: row.type, landArea: row.landArea, buildingArea: row.buildingArea }),
    area: publicArea(address),
    attention: isPropertyAttentionWorthy(attentionCounts.get(row.id) ?? {}),
    hasPdf: files.some(file => file.propertyId === row.id && file.category === "document" && file.name.toLowerCase().endsWith(".pdf")),
  }));
}

export async function getPublicSnsPropertyById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select(publicSnsFields)
    .from(properties)
    .where(and(publicSnsWhere, eq(properties.id, id)))
    .limit(1);
  const property = rows[0];
  if (!property) return null;
  const files = await db
    .select({ id: propertyFiles.id, name: propertyFiles.name, category: propertyFiles.category })
    .from(propertyFiles)
    .where(and(eq(propertyFiles.propertyId, id), eq(propertyFiles.visible, 1)))
    .orderBy(propertyFiles.createdAt);
  const { address, ...safeProperty } = property;
  return {
    ...safeProperty,
    price: safeProperty.externalPriceVisible === 1 ? safeProperty.price : null,
    priceNegotiable: safeProperty.externalPriceVisible === 1 ? safeProperty.priceNegotiable : 0,
    name: buildPublicPropertyTitle({ address, type: safeProperty.type, landArea: safeProperty.landArea, buildingArea: safeProperty.buildingArea }),
    area: publicArea(address),
    hasPdf: files.some(file => file.category === "document" && file.name.toLowerCase().endsWith(".pdf")),
  };
}

export async function hasDirectMessageThread(
  userId1: number,
  userId2: number,
  propertyId: number
) {
  const db = await getDb();
  if (!db) return false;
  const rows = await db
    .select({ id: directMessages.id })
    .from(directMessages)
    .where(
      and(
        eq(directMessages.propertyId, propertyId),
        or(
          and(
            eq(directMessages.senderId, userId1),
            eq(directMessages.receiverId, userId2)
          ),
          and(
            eq(directMessages.senderId, userId2),
            eq(directMessages.receiverId, userId1)
          )
        )
      )
    )
    .limit(1);
  return rows.length > 0;
}

export async function getPropertyNegotiationStatus(
  propertyId: number,
  viewerId: number,
  ownerId: number
) {
  const db = await getDb();
  if (!db) return { mine: false, others: false };
  const rows = await db
    .select({
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
    })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const participants = new Set<number>();
  for (const row of rows) {
    if (row.senderId !== ownerId) participants.add(row.senderId);
    if (row.receiverId !== ownerId) participants.add(row.receiverId);
  }
  return {
    mine: viewerId !== ownerId && participants.has(viewerId),
    others: [...participants].some(id => id !== viewerId),
  };
}

export async function getDirectMessageById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({
      id: directMessages.id,
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
      propertyId: directMessages.propertyId,
    })
    .from(directMessages)
    .where(eq(directMessages.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function createPublicPropertyDocumentAccess(input: {
  propertyId: number;
  email: string;
  source: "public_page" | "gas";
  accessTokenHash: string;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const result = await db.insert(publicPropertyDocumentAccesses).values(input);
  return Number(result[0].insertId);
}

export async function recordPublicPropertyDocumentView(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.transaction(async tx => {
    await tx.update(publicPropertyDocumentAccesses).set({
        viewedAt: new Date(),
        viewCount: sql`${publicPropertyDocumentAccesses.viewCount} + 1`,
      }).where(eq(publicPropertyDocumentAccesses.id, id));
    await tx.insert(publicPropertyDocumentEvents).values({ accessId: id, eventType: "view" });
  });
}

export async function getPublicPropertyDocumentAccess(accessTokenHash: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(publicPropertyDocumentAccesses)
    .where(eq(publicPropertyDocumentAccesses.accessTokenHash, accessTokenHash))
    .limit(1);
  const access = rows[0];
  if (!access || new Date(access.expiresAt).getTime() <= Date.now()) return null;
  return access;
}

export async function recordPublicPropertyDocumentDownload(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.transaction(async tx => {
    await tx.update(publicPropertyDocumentAccesses).set({
        downloadedAt: new Date(),
        downloadCount: sql`${publicPropertyDocumentAccesses.downloadCount} + 1`,
      }).where(eq(publicPropertyDocumentAccesses.id, id));
    await tx.insert(publicPropertyDocumentEvents).values({ accessId: id, eventType: "download" });
  });
}

export type DmReactionType = "request" | "handle" | "thanks";

export async function toggleDmMessageReaction(
  userId: number,
  messageId: number,
  reaction: DmReactionType
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const message = await getDirectMessageById(messageId);
  if (!message || message.receiverId !== userId) {
    throw new Error("Message not found");
  }
  const existing = await db
    .select({ reaction: dmMessageReactions.reaction })
    .from(dmMessageReactions)
    .where(and(eq(dmMessageReactions.messageId, messageId), eq(dmMessageReactions.userId, userId)))
    .limit(1);
  const removed = existing[0]?.reaction === reaction;
  if (removed) {
    await db.delete(dmMessageReactions).where(
      and(eq(dmMessageReactions.messageId, messageId), eq(dmMessageReactions.userId, userId))
    );
  } else if (existing.length > 0) {
    await db.update(dmMessageReactions)
      .set({ reaction })
      .where(and(eq(dmMessageReactions.messageId, messageId), eq(dmMessageReactions.userId, userId)));
  } else {
    await db.insert(dmMessageReactions).values({ messageId, userId, reaction });
  }
  const partnerId = message.senderId;
  if (reaction === "handle") {
    await setDmFlag(userId, partnerId, message.propertyId ?? null, !removed);
  } else if (existing[0]?.reaction === "handle") {
    await setDmFlag(userId, partnerId, message.propertyId ?? null, false);
  }
  return { removed, partnerId, propertyId: message.propertyId ?? null };
}

export async function getAnnouncementCount(
  propertyId: number
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ cnt: count() })
    .from(messages)
    .where(
      and(
        eq(messages.propertyId, propertyId),
        eq(messages.type, "announcement")
      )
    );
  return rows[0]?.cnt ?? 0;
}

export async function getAnnouncementSummaries(
  propertyIds: number[]
): Promise<
  Record<
    number,
    { count: number; latestContent: string | null; latestDate: Date | null }
  >
> {
  const db = await getDb();
  if (!db || propertyIds.length === 0) return {};
  const rows = await db
    .select({
      propertyId: messages.propertyId,
      content: messages.content,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      and(
        sql`${messages.propertyId} IN (${sql.join(
          propertyIds.map(id => sql`${id}`),
          sql`, `
        )})`,
        eq(messages.type, "announcement")
      )
    )
    .orderBy(desc(messages.createdAt));

  const result: Record<
    number,
    { count: number; latestContent: string | null; latestDate: Date | null }
  > = {};
  for (const id of propertyIds) {
    result[id] = { count: 0, latestContent: null, latestDate: null };
  }
  for (const row of rows) {
    const entry = result[row.propertyId];
    if (entry) {
      entry.count++;
      if (!entry.latestContent) {
        entry.latestContent = row.content;
        entry.latestDate = row.createdAt;
      }
    }
  }
  return result;
}

export async function getDmUserIdsForProperty(
  propertyId: number,
  excludeUserId: number
): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .selectDistinct({ userId: directMessages.senderId })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const rows2 = await db
    .selectDistinct({ userId: directMessages.receiverId })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const ids = new Set([
    ...rows.map(r => r.userId),
    ...rows2.map(r => r.userId),
  ]);
  ids.delete(excludeUserId);
  return [...ids];
}

export async function getInterestedUserIdsForProperty(
  propertyId: number,
  excludeUserId: number
): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const dmSenders = await db
    .selectDistinct({ userId: directMessages.senderId })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const dmReceivers = await db
    .selectDistinct({ userId: directMessages.receiverId })
    .from(directMessages)
    .where(eq(directMessages.propertyId, propertyId));
  const favUsers = await db
    .selectDistinct({ userId: favorites.userId })
    .from(favorites)
    .where(eq(favorites.propertyId, propertyId));
  const ids = new Set([
    ...dmSenders.map(r => r.userId),
    ...dmReceivers.map(r => r.userId),
    ...favUsers.map(r => r.userId),
  ]);
  ids.delete(excludeUserId);
  return [...ids];
}

export async function sendDirectMessage(
  senderId: number,
  receiverId: number,
  content: string,
  propertyId: number | null = null
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db
    .insert(directMessages)
    .values({
      senderId,
      receiverId,
      content,
      propertyId: propertyId && propertyId > 0 ? propertyId : null,
    });
  return Number(result[0].insertId);
}

export async function createDmAttachments(messageId: number, uploaderId: number, items: Array<{ objectKey: string; fileName: string; mimeType: string; size: number; expiresAt: Date }>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (items.length) await db.insert(dmAttachments).values(items.map(item => ({ ...item, messageId, uploaderId })));
}

export async function getDmAttachmentForUser(id: number, userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({
    id: dmAttachments.id, objectKey: dmAttachments.objectKey, fileName: dmAttachments.fileName,
    mimeType: dmAttachments.mimeType, size: dmAttachments.size, expiresAt: dmAttachments.expiresAt,
    deletedAt: dmAttachments.deletedAt, senderId: directMessages.senderId, receiverId: directMessages.receiverId,
  }).from(dmAttachments).innerJoin(directMessages, eq(dmAttachments.messageId, directMessages.id))
    .where(and(eq(dmAttachments.id, id), or(eq(directMessages.senderId, userId), eq(directMessages.receiverId, userId)))).limit(1);
  return rows[0] ?? null;
}

export async function getDmUploadBytesSince(userId: number, since: Date) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db.select({ total: sql<number>`COALESCE(SUM(${dmAttachments.size}), 0)` }).from(dmAttachments)
    .where(and(eq(dmAttachments.uploaderId, userId), gte(dmAttachments.createdAt, since)));
  return Number(rows[0]?.total ?? 0);
}

export async function getExpiredDmAttachments(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: dmAttachments.id, objectKey: dmAttachments.objectKey }).from(dmAttachments)
    .where(and(isNull(dmAttachments.deletedAt), lte(dmAttachments.expiresAt, new Date()))).limit(limit);
}

export async function markDmAttachmentDeleted(id: number) {
  const db = await getDb();
  if (db) await db.update(dmAttachments).set({ deletedAt: new Date() }).where(eq(dmAttachments.id, id));
}

export async function getDmAttachmentsForMessage(messageId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: dmAttachments.id, objectKey: dmAttachments.objectKey }).from(dmAttachments).where(eq(dmAttachments.messageId, messageId));
}

export async function queueDmNotificationBatch(
  senderId: number,
  receiverId: number,
  propertyId: number | null,
  content: string
) {
  if (!process.env.DATABASE_URL) return { sendImmediately: true };
  const connection = await mysql.createConnection(process.env.DATABASE_URL);
  const propertyKey = propertyId ?? 0;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<
      Array<RowDataPacket & { id: number }>
    >(
      `SELECT id FROM dm_notification_batches
       WHERE senderId = ? AND receiverId = ? AND propertyKey = ? FOR UPDATE`,
      [senderId, receiverId, propertyKey]
    );

    if (rows.length === 0) {
      await connection.query(
        `INSERT INTO dm_notification_batches
          (senderId, receiverId, propertyKey, messages, dueAt, status)
         VALUES (?, ?, ?, JSON_ARRAY(?), DATE_ADD(NOW(), INTERVAL 3 MINUTE), 'pending')`,
        [senderId, receiverId, propertyKey, content]
      );
      await connection.commit();
      return { sendImmediately: false };
    }
    await connection.query(
      `UPDATE dm_notification_batches
       SET messages = JSON_ARRAY_APPEND(messages, '$', ?),
           dueAt = DATE_ADD(NOW(), INTERVAL 3 MINUTE), status = 'pending'
       WHERE id = ?`,
      [content, rows[0].id]
    );
    await connection.commit();
    return { sendImmediately: false };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function claimDueDmNotificationBatches() {
  if (!process.env.DATABASE_URL) return [];
  const connection = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    await connection.beginTransaction();
    await connection.query(
      `DELETE FROM dm_notification_batches
       WHERE status = 'pending' AND dueAt <= NOW() AND JSON_LENGTH(messages) = 0`
    );
    const [rows] = await connection.query<
      Array<
        RowDataPacket & {
          id: number;
          senderId: number;
          receiverId: number;
          propertyKey: number;
          messages: string | string[];
        }
      >
    >(
      `SELECT id, senderId, receiverId, propertyKey, messages
       FROM dm_notification_batches
       WHERE status = 'pending' AND dueAt <= NOW() AND JSON_LENGTH(messages) > 0
       ORDER BY dueAt ASC LIMIT 50 FOR UPDATE`
    );
    if (rows.length) {
      await connection.query(
        `UPDATE dm_notification_batches SET status = 'sending', messages = JSON_ARRAY()
         WHERE id IN (${rows.map(() => "?").join(",")})`,
        rows.map(row => row.id)
      );
    }
    await connection.commit();
    return rows.map(row => {
      const messages: string[] =
        typeof row.messages === "string"
          ? JSON.parse(row.messages)
          : row.messages;
      return {
        id: row.id,
        senderId: row.senderId,
        receiverId: row.receiverId,
        propertyId: row.propertyKey || null,
        messages,
      };
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function completeDmNotificationBatch(
  id: number,
  sent: boolean,
  messages: string[] = []
) {
  if (!process.env.DATABASE_URL) return;
  const connection = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    if (sent) {
      await connection.query(
        `DELETE FROM dm_notification_batches WHERE id = ? AND status = 'sending'`,
        [id]
      );
    } else {
      await connection.query(
        `UPDATE dm_notification_batches
         SET status = 'pending', messages = ?,
             dueAt = DATE_ADD(NOW(), INTERVAL 3 MINUTE)
         WHERE id = ? AND status = 'sending'`,
        [JSON.stringify(messages), id]
      );
    }
  } finally {
    await connection.end();
  }
}

export async function deleteOwnDirectMessage(
  messageId: number,
  userId: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const message = await db
    .select({ id: directMessages.id })
    .from(directMessages)
    .where(
      and(eq(directMessages.id, messageId), eq(directMessages.senderId, userId))
    )
    .limit(1);
  if (!message.length) return false;
  await db.delete(dmMessageReactions).where(eq(dmMessageReactions.messageId, messageId));
  await db
    .delete(directMessages)
    .where(
      and(eq(directMessages.id, messageId), eq(directMessages.senderId, userId))
    );
  return true;
}

export async function getDirectMessageThreads(userId: number) {
  const db = await getDb();
  if (!db) return [];

  const allDms = await db
    .select({
      id: directMessages.id,
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
      propertyId: directMessages.propertyId,
      content: directMessages.content,
      createdAt: directMessages.createdAt,
    })
    .from(directMessages)
    .where(
      or(
        eq(directMessages.senderId, userId),
        eq(directMessages.receiverId, userId)
      )
    );

  if (allDms.length === 0) return [];

  const threadMap = new Map<
    string,
    {
      partnerId: number;
      propertyId: number | null;
      lastAt: Date;
      count: number;
      firstMessageId: number;
      initiatedByMe: boolean;
    }
  >();
  for (const dm of allDms) {
    const partnerId = dm.senderId === userId ? dm.receiverId : dm.senderId;
    const propertyId = dm.propertyId && dm.propertyId > 0 ? dm.propertyId : null;
    const key = `${partnerId}-${propertyId ?? 0}`;
    // 旧仕様では、募集への提案承認時の最初のDMを募集者から送信していた。
    // この自動生成文に限り、商談を始めた側は実際の提案者（受信者）として扱う。
    const initiatedByCurrentUser = dm.content.includes(
      "へのご提案を確認しました。メッセージを開始します。"
    )
      ? dm.receiverId === userId
      : dm.senderId === userId;
    const existing = threadMap.get(key);
    if (!existing) {
      threadMap.set(key, {
        partnerId,
        propertyId,
        lastAt: dm.createdAt,
        count: 1,
        firstMessageId: dm.id,
        initiatedByMe: initiatedByCurrentUser,
      });
    } else {
      const isEarlier = dm.id < existing.firstMessageId;
      threadMap.set(key, {
        ...existing,
        count: existing.count + 1,
        lastAt: dm.createdAt > existing.lastAt ? dm.createdAt : existing.lastAt,
        firstMessageId: isEarlier ? dm.id : existing.firstMessageId,
        initiatedByMe: isEarlier
          ? initiatedByCurrentUser
          : existing.initiatedByMe,
      });
    }
  }

  const partnerIds = [
    ...new Set(Array.from(threadMap.values()).map(t => t.partnerId)),
  ];
  const propertyIds = [
    ...new Set(
      Array.from(threadMap.values())
        .map(t => t.propertyId)
        .filter((id): id is number => id !== null)
    ),
  ];

  const partners =
    partnerIds.length > 0
      ? await db
          .select({
            id: users.id,
            name: users.name,
            company: users.company,
            verified: users.verified,
            businessCardBase64: users.businessCardBase64,
          })
          .from(users)
          .where(
            sql`${users.id} IN (${sql.join(
              partnerIds.map(id => sql`${id}`),
              sql`, `
            )})`
          )
      : [];

  const props =
    propertyIds.length > 0
      ? await db
          .select({
            id: properties.id,
            name: properties.name,
            published: properties.published,
          })
          .from(properties)
          .where(
            sql`${properties.id} IN (${sql.join(
              propertyIds.map(id => sql`${id}`),
              sql`, `
            )})`
          )
      : [];

  // 削除済み物件の名前をスナップショットから補完
  const foundPropIds = new Set(props.map(p => p.id));
  const missingPropIds = propertyIds.filter(id => !foundPropIds.has(id));
  if (missingPropIds.length > 0) {
    const snapshots = await db.execute<{ propertyId: number; name: string }>(
      sql`SELECT propertyId, name FROM property_name_snapshots WHERE propertyId IN (${sql.join(
        missingPropIds.map(id => sql`${id}`),
        sql`, `
      )})`
    );
    for (const row of snapshots[0] as unknown as Array<{
      propertyId: number;
      name: string;
    }>) {
      props.push({
        id: row.propertyId,
        name: `${row.name}（削除済み）`,
        published: 0,
      });
    }
  }

  const readStatuses = await db
    .select({
      partnerId: dmReadStatus.partnerId,
      propertyId: dmReadStatus.propertyId,
      flagged: dmReadStatus.flagged,
      lastReadAt: dmReadStatus.lastReadAt,
    })
    .from(dmReadStatus)
    .where(eq(dmReadStatus.userId, userId));
  const flagMap = new Map<string, boolean>();
  const readAtMap = new Map<string, Date>();
  for (const rs of readStatuses) {
    const key = `${rs.partnerId}-${rs.propertyId ?? 0}`;
    flagMap.set(key, rs.flagged === 1);
    if (rs.lastReadAt) readAtMap.set(key, rs.lastReadAt);
  }

  return Array.from(threadMap.values())
    .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime())
    .map(thread => {
      const partner = partners.find(p => p.id === thread.partnerId);
      const prop = thread.propertyId
        ? props.find(p => p.id === thread.propertyId)
        : null;
      return {
        partnerId: thread.partnerId,
        partnerName: partner?.name ?? "不明",
        partnerCompany: partner?.company ?? null,
        partnerVerified: partner?.verified ?? 0,
        partnerHasCard: !!partner?.businessCardBase64,
        propertyId: thread.propertyId,
        propertyName: prop?.name ?? null,
        propertyPublished: prop?.published ?? null,
        messageCount: thread.count,
        initiatedByMe: thread.initiatedByMe,
        lastMessageAt: thread.lastAt,
        flagged:
          flagMap.get(`${thread.partnerId}-${thread.propertyId ?? 0}`) ?? false,
        lastReadAt:
          readAtMap.get(`${thread.partnerId}-${thread.propertyId ?? 0}`) ??
          null,
      };
    });
}

export async function setDmFlag(
  userId: number,
  partnerId: number,
  propertyId: number | null,
  flagged: boolean
) {
  const db = await getDb();
  if (!db) return;
  const propCond =
    propertyId !== null
      ? and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          eq(dmReadStatus.propertyId, propertyId)
        )
      : and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          sql`${dmReadStatus.propertyId} IS NULL`
        );
  const existing = await db
    .select()
    .from(dmReadStatus)
    .where(propCond!)
    .limit(1);
  if (existing.length > 0) {
    await db
      .update(dmReadStatus)
      .set({ flagged: flagged ? 1 : 0 })
      .where(propCond!);
  } else {
    await db.insert(dmReadStatus).values({
      userId,
      partnerId,
      propertyId,
      lastReadAt: new Date(),
      flagged: flagged ? 1 : 0,
    });
  }
  if (!flagged) {
    const participantCondition = or(
      and(eq(directMessages.senderId, userId), eq(directMessages.receiverId, partnerId)),
      and(eq(directMessages.senderId, partnerId), eq(directMessages.receiverId, userId))
    );
    const messageCondition = propertyId !== null
      ? and(participantCondition, eq(directMessages.propertyId, propertyId))
      : and(participantCondition, or(sql`${directMessages.propertyId} IS NULL`, eq(directMessages.propertyId, 0)));
    const threadMessages = await db
      .select({ id: directMessages.id })
      .from(directMessages)
      .where(messageCondition!);
    if (threadMessages.length > 0) {
      await db.delete(dmMessageReactions).where(
        and(
          eq(dmMessageReactions.userId, userId),
          eq(dmMessageReactions.reaction, "handle"),
          inArray(dmMessageReactions.messageId, threadMessages.map(message => message.id))
        )
      );
    }
  }
}

export async function shareContact(
  userId: number,
  partnerId: number,
  propertyId: number | null
) {
  const db = await getDb();
  if (!db) return;
  const propCond =
    propertyId !== null
      ? and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          eq(dmReadStatus.propertyId, propertyId)
        )
      : and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          sql`${dmReadStatus.propertyId} IS NULL`
        );
  const existing = await db
    .select()
    .from(dmReadStatus)
    .where(propCond!)
    .limit(1);
  if (existing.length > 0) {
    await db.update(dmReadStatus).set({ contactShared: 1 }).where(propCond!);
  } else {
    await db.insert(dmReadStatus).values({
      userId,
      partnerId,
      propertyId,
      lastReadAt: new Date(),
      contactShared: 1,
    });
  }
}

export async function getContactShareStatus(
  userId: number,
  partnerId: number,
  propertyId: number | null
) {
  const db = await getDb();
  if (!db) return { mineShared: false, partnerShared: false };
  const mineCond =
    propertyId !== null
      ? and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          eq(dmReadStatus.propertyId, propertyId)
        )
      : and(
          eq(dmReadStatus.userId, userId),
          eq(dmReadStatus.partnerId, partnerId),
          sql`${dmReadStatus.propertyId} IS NULL`
        );
  const partnerCond =
    propertyId !== null
      ? and(
          eq(dmReadStatus.userId, partnerId),
          eq(dmReadStatus.partnerId, userId),
          eq(dmReadStatus.propertyId, propertyId)
        )
      : and(
          eq(dmReadStatus.userId, partnerId),
          eq(dmReadStatus.partnerId, userId),
          sql`${dmReadStatus.propertyId} IS NULL`
        );
  const [mineRows, partnerRows] = await Promise.all([
    db
      .select({ contactShared: dmReadStatus.contactShared })
      .from(dmReadStatus)
      .where(mineCond!)
      .limit(1),
    db
      .select({ contactShared: dmReadStatus.contactShared })
      .from(dmReadStatus)
      .where(partnerCond!)
      .limit(1),
  ]);
  return {
    mineShared: mineRows[0]?.contactShared === 1,
    partnerShared: partnerRows[0]?.contactShared === 1,
  };
}

// ---- Push Subscriptions ----

export async function savePushSubscription(
  userId: number,
  endpoint: string,
  p256dh: string,
  auth: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db
    .select()
    .from(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        eq(pushSubscriptions.endpoint, endpoint)
      )
    )
    .limit(1);
  if (existing.length === 0) {
    await db
      .insert(pushSubscriptions)
      .values({ userId, endpoint, p256dh, auth });
  }
}

export async function removePushSubscription(userId: number, endpoint: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        eq(pushSubscriptions.endpoint, endpoint)
      )
    );
}

export async function getPushSubscriptionsByUserIds(userIds: number[]) {
  const db = await getDb();
  if (!db) return [];
  if (userIds.length === 0) return [];
  return db
    .select()
    .from(pushSubscriptions)
    .where(
      sql`${pushSubscriptions.userId} IN (${sql.join(
        userIds.map(id => sql`${id}`),
        sql`, `
      )})`
    );
}

// ---- Registration Tokens ----

export async function createRegistrationToken(
  email: string,
  token: string,
  expiresAt: Date
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // 同じメールの既存トークンを全て削除してから新規作成（古いリンクを無効化）
  await db
    .delete(registrationTokens)
    .where(eq(registrationTokens.email, email));
  await db.insert(registrationTokens).values({ email, token, expiresAt });
}

export async function getRegistrationToken(token: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(registrationTokens)
    .where(eq(registrationTokens.token, token))
    .limit(1);
  return result[0] ?? null;
}

export async function markTokenUsed(token: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(registrationTokens)
    .set({ used: 1 })
    .where(eq(registrationTokens.token, token));
}

// ---- Interested Users ----

export async function getInterestedUsersForMyProperties(userId: number) {
  const db = await getDb();
  if (!db) return [];

  // 自分が登録した物件のID
  const myProps = await db
    .select({
      id: properties.id,
      name: properties.name,
      status: properties.status,
      deleted: properties.deleted,
    })
    .from(properties)
    .where(eq(properties.userId, userId));

  if (myProps.length === 0) return [];

  const propIds = myProps.map(p => p.id);

  // お気に入りしているユーザー
  const favUsers = await db
    .select({
      propertyId: favorites.propertyId,
      userId: favorites.userId,
      type: sql<string>`'favorite'`,
    })
    .from(favorites)
    .where(
      sql`${favorites.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${favorites.userId} != ${userId}`
    );

  // メモしているユーザー
  const memoUsers = await db
    .select({
      propertyId: propertyMemos.propertyId,
      userId: propertyMemos.userId,
      type: sql<string>`'memo'`,
    })
    .from(propertyMemos)
    .where(
      sql`${propertyMemos.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${propertyMemos.userId} != ${userId}`
    );

  // DMのやり取りがある相手は「問い合わせあり」として表示する
  const dmSenders = await db
    .select({
      propertyId: directMessages.propertyId,
      userId: directMessages.senderId,
      type: sql<string>`'dm'`,
    })
    .from(directMessages)
    .where(
      sql`${directMessages.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${directMessages.senderId} != ${userId}`
    );
  const dmReceivers = await db
    .select({
      propertyId: directMessages.propertyId,
      userId: directMessages.receiverId,
      type: sql<string>`'dm'`,
    })
    .from(directMessages)
    .where(
      sql`${directMessages.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${directMessages.receiverId} != ${userId}`
    );

  // PDF資料を作成したユーザー（PDF本体の保存期限とは分離した永続ログ）
  const documentUsers = await db
    .select({
      propertyId: propertyDocumentEvents.propertyId,
      userId: propertyDocumentEvents.userId,
      type: sql<string>`'document'`,
      documentCount: propertyDocumentEvents.generationCount,
      lastDocumentAt: propertyDocumentEvents.lastGeneratedAt,
    })
    .from(propertyDocumentEvents)
    .where(
      sql`${propertyDocumentEvents.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${propertyDocumentEvents.userId} != ${userId}`
    );

  // 閲覧だけでは興味者に追加せず、既存の興味者に回数を補足する
  const viewUsers = await db
    .select({
      propertyId: propertyViewEvents.propertyId,
      userId: propertyViewEvents.userId,
      viewCount: count(propertyViewEvents.id),
      lastViewedAt: sql<Date>`MAX(${propertyViewEvents.viewedAt})`,
    })
    .from(propertyViewEvents)
    .where(
      sql`${propertyViewEvents.propertyId} IN (${sql.join(
        propIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${propertyViewEvents.userId} != ${userId}`
    )
    .groupBy(propertyViewEvents.propertyId, propertyViewEvents.userId);

  // ユニークなユーザーID
  const allEntries = [
    ...favUsers,
    ...memoUsers,
    ...dmSenders.map(entry => ({ ...entry, propertyId: entry.propertyId! })),
    ...dmReceivers.map(entry => ({ ...entry, propertyId: entry.propertyId! })),
    ...documentUsers.map(entry => ({
      propertyId: entry.propertyId,
      userId: entry.userId,
      type: entry.type,
    })),
  ];
  const userIdSet = new Set(allEntries.map(e => e.userId));
  if (userIdSet.size === 0) return [];

  const userIds = Array.from(userIdSet);
  const userList = await db
    .select({
      id: users.id,
      name: users.name,
      company: users.company,
      email: users.email,
      phone: users.phone,
      fax: users.fax,
      license: users.license,
      showCompany: users.showCompany,
      verified: users.verified,
      businessCardBase64: users.businessCardBase64,
      role: users.role,
    })
    .from(users)
    .where(
      sql`${users.id} IN (${sql.join(
        userIds.map(id => sql`${id}`),
        sql`, `
      )}) AND ${users.role} IN ('user', 'management')`
    );

  // 物件ごと・ユーザーごとにグループ化
  const result: {
    propertyId: number;
    propertyName: string;
    propertyStatus: "available" | "negotiating" | "sold";
    propertyDeleted: number;
    userId: number;
    userName: string | null;
    userCompany: string | null;
    userEmail: string;
    userPhone: string | null;
    userFax: string | null;
    userLicense: string | null;
    showCompany: number;
    verified: number;
    types: string[];
    documentCount: number;
    lastDocumentAt: Date | null;
    viewCount: number;
    lastViewedAt: Date | null;
  }[] = [];

  for (const entry of allEntries) {
    const u = userList.find(u => u.id === entry.userId);
    if (!u) continue;
    const prop = myProps.find(p => p.id === entry.propertyId);
    if (!prop) continue;
    const document = documentUsers.find(
      item => item.propertyId === entry.propertyId && item.userId === entry.userId
    );
    const view = viewUsers.find(
      item => item.propertyId === entry.propertyId && item.userId === entry.userId
    );
    const existing = result.find(
      r => r.propertyId === entry.propertyId && r.userId === entry.userId
    );
    if (existing) {
      if (!existing.types.includes(entry.type)) existing.types.push(entry.type);
    } else {
      result.push({
        propertyId: entry.propertyId,
        propertyName: prop.name,
        propertyStatus: prop.status,
        propertyDeleted: prop.deleted,
        userId: u.id,
        userName: u.name,
        userCompany: u.company,
        userEmail: u.email,
        userPhone: u.phone,
        userFax: u.fax,
        userLicense: u.license,
        showCompany: u.showCompany,
        verified: u.verified === 1 && !!u.businessCardBase64 ? 1 : 0,
        types: [entry.type],
        documentCount: document?.documentCount ?? 0,
        lastDocumentAt: document?.lastDocumentAt ?? null,
        viewCount: view?.viewCount ?? 0,
        lastViewedAt: view?.lastViewedAt ?? null,
      });
    }
  }

  return result;
}

export async function getBuyerPreference(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(buyerPreferences)
    .where(eq(buyerPreferences.userId, userId));
  return rows[0] ?? null;
}

export async function upsertBuyerPreference(
  userId: number,
  data: {
    areas?: string[] | null;
    types?: string[] | null;
    minPrice?: number | null;
    maxPrice?: number | null;
    minLandArea?: number | null;
    maxLandArea?: number | null;
    stations?: string | null;
    notes?: string | null;
  }
) {
  const db = await getDb();
  if (!db) return;
  const existing = await getBuyerPreference(userId);
  if (existing) {
    await db
      .update(buyerPreferences)
      .set(data)
      .where(eq(buyerPreferences.userId, userId));
  } else {
    await db.insert(buyerPreferences).values({ userId, ...data });
  }
}

export async function listPropertySearchRequests(
  viewerUserId: number,
  canSeeAnonymous = false
) {
  const db = await getDb();
  if (!db) return [];
  const proposalCount = db
    .select({
      requestId: propertySearchProposals.requestId,
      count: count().as("proposalCount"),
    })
    .from(propertySearchProposals)
    .groupBy(propertySearchProposals.requestId)
    .as("proposal_count");
  const unreadProposalCount = db
    .select({
      requestId: propertySearchProposals.requestId,
      count: count().as("unreadProposalCount"),
    })
    .from(propertySearchProposals)
    .where(isNull(propertySearchProposals.viewedAt))
    .groupBy(propertySearchProposals.requestId)
    .as("unread_proposal_count");
  return db
    .select({
      id: propertySearchRequests.id,
      userId: propertySearchRequests.userId,
      title: propertySearchRequests.title,
      areas: propertySearchRequests.areas,
      propertyTypes: propertySearchRequests.propertyTypes,
      minPrice: propertySearchRequests.minPrice,
      maxPrice: propertySearchRequests.maxPrice,
      minArea: propertySearchRequests.minArea,
      maxArea: propertySearchRequests.maxArea,
      purpose: propertySearchRequests.purpose,
      purchaseTiming: propertySearchRequests.purchaseTiming,
      conditions: propertySearchRequests.conditions,
      notes: propertySearchRequests.notes,
      publicListingConsent: propertySearchRequests.publicListingConsent,
      anonymous: propertySearchRequests.anonymous,
      adminHidden: propertySearchRequests.adminHidden,
      status: propertySearchRequests.status,
      publishedAt: propertySearchRequests.publishedAt,
      expiresAt: propertySearchRequests.expiresAt,
      createdAt: propertySearchRequests.createdAt,
      requesterName: sql<
        string | null
      >`CASE WHEN ${propertySearchRequests.anonymous} = 1 AND ${propertySearchRequests.userId} != ${viewerUserId} AND ${canSeeAnonymous ? 0 : 1} = 1 THEN NULL ELSE ${users.name} END`,
      requesterCompany: sql<
        string | null
      >`CASE WHEN ${propertySearchRequests.anonymous} = 1 AND ${propertySearchRequests.userId} != ${viewerUserId} AND ${canSeeAnonymous ? 0 : 1} = 1 THEN NULL ELSE ${users.company} END`,
      requesterEmail: sql<
        string | null
      >`CASE WHEN ${canSeeAnonymous ? 1 : 0} = 1 THEN ${users.email} ELSE NULL END`,
      requesterVerified: sql<number>`CASE WHEN ${users.verified} = 1 AND ${users.businessCardBase64} IS NOT NULL THEN 1 ELSE 0 END`,
      proposalCount: sql<number>`CASE WHEN ${propertySearchRequests.userId} = ${viewerUserId} OR ${canSeeAnonymous ? 1 : 0} = 1 THEN COALESCE(${proposalCount.count}, 0) ELSE 0 END`,
      unreadProposalCount: sql<number>`CASE WHEN ${propertySearchRequests.userId} = ${viewerUserId} THEN COALESCE(${unreadProposalCount.count}, 0) ELSE 0 END`,
    })
    .from(propertySearchRequests)
    .leftJoin(users, eq(propertySearchRequests.userId, users.id))
    .leftJoin(
      proposalCount,
      eq(propertySearchRequests.id, proposalCount.requestId)
    )
    .leftJoin(
      unreadProposalCount,
      eq(propertySearchRequests.id, unreadProposalCount.requestId)
    )
    .where(
      canSeeAnonymous
        ? undefined
        : and(
            eq(propertySearchRequests.adminHidden, 0),
            or(
              eq(propertySearchRequests.userId, viewerUserId),
              and(
                inArray(propertySearchRequests.status, [
                  "active",
                  "negotiating",
                ]),
                sql`${propertySearchRequests.expiresAt} > NOW()`
              )
            )
          )
    )
    .orderBy(desc(propertySearchRequests.createdAt));
}

export async function countActivePropertySearchRequests(
  userId: number,
  excludeId?: number
) {
  const db = await getDb();
  if (!db) return 0;
  const conditions = [
    eq(propertySearchRequests.userId, userId),
    inArray(propertySearchRequests.status, ["active", "negotiating"]),
    sql`${propertySearchRequests.expiresAt} > NOW()`,
  ];
  if (excludeId !== undefined) {
    conditions.push(ne(propertySearchRequests.id, excludeId));
  }
  const [result] = await db
    .select({ value: count() })
    .from(propertySearchRequests)
    .where(and(...conditions));
  return Number(result?.value ?? 0);
}

export async function deletePropertySearchRequestAdmin(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [request] = await db
    .select({
      id: propertySearchRequests.id,
      title: propertySearchRequests.title,
    })
    .from(propertySearchRequests)
    .where(eq(propertySearchRequests.id, id))
    .limit(1);
  if (!request) return null;

  // 提案物件と既存DMは残し、削除する募集との紐付けだけを外す。
  await db
    .update(properties)
    .set({ proposalRequestId: null })
    .where(eq(properties.proposalRequestId, id));
  await db
    .delete(propertySearchProposals)
    .where(eq(propertySearchProposals.requestId, id));
  await db
    .delete(propertySearchRequests)
    .where(eq(propertySearchRequests.id, id));
  return request;
}

export async function setPropertySearchRequestHiddenAdmin(
  id: number,
  hidden: boolean
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db
    .update(propertySearchRequests)
    .set({ adminHidden: hidden ? 1 : 0 })
    .where(eq(propertySearchRequests.id, id));
  return (result[0] as any).affectedRows > 0;
}

export async function createPropertySearchRequest(
  userId: number,
  data: {
    title: string;
    areas: string[];
    propertyTypes: string[];
    minPrice?: number | null;
    maxPrice?: number | null;
    minArea?: number | null;
    maxArea?: number | null;
    purpose?: string | null;
    purchaseTiming?: string | null;
    conditions?: Record<string, string | number | null> | null;
    notes?: string | null;
    publicListingConsent?: boolean;
    anonymous: boolean;
    status?: "draft" | "active";
  }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(propertySearchRequests).values({
    userId,
    ...data,
    publicListingConsent: data.publicListingConsent ? 1 : 0,
      publicListingSource: "member",
    publicListingConsentedAt: data.publicListingConsent ? new Date() : null,
    publicListingConsentVersion: data.publicListingConsent ? PUBLIC_RECRUITMENT_CONSENT_VERSION : null,
    anonymous: data.anonymous ? 1 : 0,
    status: data.status ?? "active",
    publishedAt: data.status === "draft" ? null : new Date(),
    expiresAt: recruitmentExpiry(),
  });
  const id = Number(result[0].insertId);
  if (data.status !== "draft") notifyPublishedPropertySearch(id);
  return id;
}

export async function updatePropertySearchRequest(
  id: number,
  userId: number,
  data: {
    title: string;
    areas: string[];
    propertyTypes: string[];
    minPrice?: number | null;
    maxPrice?: number | null;
    minArea?: number | null;
    maxArea?: number | null;
    purpose?: string | null;
    purchaseTiming?: string | null;
    conditions?: Record<string, string | number | null> | null;
    notes?: string | null;
    publicListingConsent?: boolean;
    anonymous: boolean;
    status: "draft" | "active";
  }
) {
  const db = await getDb();
  if (!db) return false;
  const existing = await db
    .select({
      status: propertySearchRequests.status,
      publishedAt: propertySearchRequests.publishedAt,
    })
    .from(propertySearchRequests)
    .where(
      and(
        eq(propertySearchRequests.id, id),
        eq(propertySearchRequests.userId, userId)
      )
    )
    .limit(1);
  if (!existing[0] || existing[0].status === "closed") return false;
  if (existing[0].status !== "draft" && data.status === "draft") return false;
  const nextStatus =
    existing[0].status === "draft" ? data.status : existing[0].status;
  const result = await db
    .update(propertySearchRequests)
    .set({
      ...data,
      publicListingConsent: data.publicListingConsent ? 1 : 0,
      publicListingSource: "member",
      publicListingConsentedAt: data.publicListingConsent ? new Date() : null,
      publicListingConsentVersion: data.publicListingConsent ? PUBLIC_RECRUITMENT_CONSENT_VERSION : null,
      anonymous: data.anonymous ? 1 : 0,
      status: nextStatus,
      ...(existing[0].status === "draft" && nextStatus === "active"
        ? { expiresAt: recruitmentExpiry() } : {}),
      publishedAt:
        nextStatus === "draft" ? null : (existing[0].publishedAt ?? new Date()),
    })
    .where(
      and(
        eq(propertySearchRequests.id, id),
        eq(propertySearchRequests.userId, userId)
      )
    );
  const success = result[0].affectedRows > 0;
  if (success && existing[0].status === "draft" && nextStatus === "active") notifyPublishedPropertySearch(id);
  return success;
}

export async function closePropertySearchRequest(id: number, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const request = await db
    .select({
      id: propertySearchRequests.id,
      title: propertySearchRequests.title,
      status: propertySearchRequests.status,
    })
    .from(propertySearchRequests)
    .where(
      and(
        eq(propertySearchRequests.id, id),
        eq(propertySearchRequests.userId, userId)
      )
    )
    .limit(1);
  if (!request[0] || request[0].status === "closed") return null;
  const pendingProposals = await db
    .select({
      userId: propertySearchProposals.userId,
      propertyId: propertySearchProposals.propertyId,
    })
    .from(propertySearchProposals)
    .where(
      and(
        eq(propertySearchProposals.requestId, id),
        eq(propertySearchProposals.status, "proposed")
      )
    );
  await db.transaction(async tx => {
    await tx
      .update(propertySearchRequests)
      .set({ status: "closed" })
      .where(eq(propertySearchRequests.id, id));
    await tx
      .update(propertySearchProposals)
      .set({ status: "declined" })
      .where(
        and(
          eq(propertySearchProposals.requestId, id),
          eq(propertySearchProposals.status, "proposed")
        )
      );
  });
  return {
    requestTitle: request[0].title,
    pendingProposals,
  };
}

export async function returnPropertySearchRequestToDraft(
  id: number,
  userId: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const request = await db
    .select({
      id: propertySearchRequests.id,
      title: propertySearchRequests.title,
      status: propertySearchRequests.status,
    })
    .from(propertySearchRequests)
    .where(
      and(
        eq(propertySearchRequests.id, id),
        eq(propertySearchRequests.userId, userId)
      )
    )
    .limit(1);
  if (!request[0] || request[0].status !== "active") return null;
  const proposal = await db
    .select({ id: propertySearchProposals.id })
    .from(propertySearchProposals)
    .where(eq(propertySearchProposals.requestId, id))
    .limit(1);
  if (proposal.length > 0) return { blocked: true as const };
  await db
    .update(propertySearchRequests)
    .set({ status: "draft", publishedAt: null })
    .where(
      and(
        eq(propertySearchRequests.id, id),
        eq(propertySearchRequests.userId, userId)
      )
    );
  return { blocked: false as const, title: request[0].title };
}

export async function createPropertySearchProposal(
  userId: number,
  data: { requestId: number; propertyId?: number | null; message: string }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const request = await db
    .select()
    .from(propertySearchRequests)
    .where(eq(propertySearchRequests.id, data.requestId))
    .limit(1);
  if (
    !request[0] ||
    request[0].userId === userId ||
    !["active", "negotiating"].includes(request[0].status) ||
    new Date(request[0].expiresAt) <= new Date()
  )
    return false;
  const existingProposal = await db
    .select({ id: propertySearchProposals.id })
    .from(propertySearchProposals)
    .where(
      and(
        eq(propertySearchProposals.requestId, data.requestId),
        eq(propertySearchProposals.userId, userId)
      )
    )
    .limit(1);
  if (existingProposal.length > 0) return { duplicate: true as const };
  if (data.propertyId) {
    const property = await db
      .select({
        id: properties.id,
        userId: properties.userId,
        published: properties.published,
        deleted: properties.deleted,
        visibilityScope: properties.visibilityScope,
        proposalTargetUserId: properties.proposalTargetUserId,
        proposalRequestId: properties.proposalRequestId,
      })
      .from(properties)
      .where(eq(properties.id, data.propertyId))
      .limit(1);
    if (
      !property[0] ||
      property[0].userId !== userId ||
      property[0].published !== 1 ||
      property[0].deleted === 1 ||
      (property[0].visibilityScope === "proposal" &&
        (property[0].proposalRequestId !== data.requestId ||
          property[0].proposalTargetUserId !== request[0].userId))
    )
      return false;
  }
  await db.insert(propertySearchProposals).values({ userId, ...data });
  return {
    duplicate: false as const,
    requesterId: request[0].userId,
    requestTitle: request[0].title,
  };
}

export async function getMyPropertySearchProposal(
  requestId: number,
  userId: number
) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({
      id: propertySearchProposals.id,
      requestId: propertySearchProposals.requestId,
      propertyId: propertySearchProposals.propertyId,
      message: propertySearchProposals.message,
      status: propertySearchProposals.status,
      createdAt: propertySearchProposals.createdAt,
      propertyName: properties.name,
      requesterId: propertySearchRequests.userId,
    })
    .from(propertySearchProposals)
    .innerJoin(
      propertySearchRequests,
      eq(propertySearchProposals.requestId, propertySearchRequests.id)
    )
    .leftJoin(properties, eq(propertySearchProposals.propertyId, properties.id))
    .where(
      and(
        eq(propertySearchProposals.requestId, requestId),
        eq(propertySearchProposals.userId, userId)
      )
    )
    .orderBy(desc(propertySearchProposals.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function countUnreadPropertySearchProposals(userId: number) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ count: count() })
    .from(propertySearchProposals)
    .innerJoin(
      propertySearchRequests,
      eq(propertySearchProposals.requestId, propertySearchRequests.id)
    )
    .where(
      and(
        eq(propertySearchRequests.userId, userId),
        isNull(propertySearchProposals.viewedAt)
      )
    );
  return Number(rows[0]?.count ?? 0);
}

export async function markPropertySearchProposalsViewed(
  requestId: number,
  userId: number
) {
  const db = await getDb();
  if (!db) return false;
  const owned = await db
    .select({ id: propertySearchRequests.id })
    .from(propertySearchRequests)
    .where(
      and(
        eq(propertySearchRequests.id, requestId),
        eq(propertySearchRequests.userId, userId)
      )
    )
    .limit(1);
  if (!owned[0]) return false;
  await db
    .update(propertySearchProposals)
    .set({ viewedAt: new Date() })
    .where(
      and(
        eq(propertySearchProposals.requestId, requestId),
        isNull(propertySearchProposals.viewedAt)
      )
    );
  return true;
}

export async function acceptPropertySearchProposal(
  proposalId: number,
  requesterId: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select({
      proposalId: propertySearchProposals.id,
      proposerId: propertySearchProposals.userId,
      propertyId: propertySearchProposals.propertyId,
      proposalMessage: propertySearchProposals.message,
      propertyName: properties.name,
      proposalStatus: propertySearchProposals.status,
      requestId: propertySearchRequests.id,
      requestTitle: propertySearchRequests.title,
      requestStatus: propertySearchRequests.status,
      requesterId: propertySearchRequests.userId,
    })
    .from(propertySearchProposals)
    .innerJoin(
      propertySearchRequests,
      eq(propertySearchProposals.requestId, propertySearchRequests.id)
    )
    .leftJoin(properties, eq(propertySearchProposals.propertyId, properties.id))
    .where(eq(propertySearchProposals.id, proposalId))
    .limit(1);
  const row = rows[0];
  if (
    !row ||
    row.requesterId !== requesterId ||
    row.requestStatus === "closed" ||
    row.proposalStatus !== "proposed"
  )
    return null;
  await db.transaction(async tx => {
    await tx
      .update(propertySearchProposals)
      .set({ status: "accepted" })
      .where(eq(propertySearchProposals.id, proposalId));
    await tx
      .update(propertySearchRequests)
      .set({ status: "negotiating" })
      .where(eq(propertySearchRequests.id, row.requestId));
  });
  return row;
}

export async function listPropertySearchProposals(
  requestId: number,
  requesterId: number
) {
  const db = await getDb();
  if (!db) return [];
  const owned = await db
    .select({ id: propertySearchRequests.id })
    .from(propertySearchRequests)
    .where(
      and(
        eq(propertySearchRequests.id, requestId),
        eq(propertySearchRequests.userId, requesterId)
      )
    )
    .limit(1);
  if (!owned[0]) return [];
  return db
    .select({
      id: propertySearchProposals.id,
      requestId: propertySearchProposals.requestId,
      userId: propertySearchProposals.userId,
      propertyId: propertySearchProposals.propertyId,
      message: propertySearchProposals.message,
      status: propertySearchProposals.status,
      createdAt: propertySearchProposals.createdAt,
      userName: users.name,
      userCompany: users.company,
      userVerified: sql<number>`CASE WHEN ${users.verified} = 1 AND ${users.businessCardBase64} IS NOT NULL THEN 1 ELSE 0 END`,
      propertyName: properties.name,
    })
    .from(propertySearchProposals)
    .leftJoin(users, eq(propertySearchProposals.userId, users.id))
    .leftJoin(properties, eq(propertySearchProposals.propertyId, properties.id))
    .where(eq(propertySearchProposals.requestId, requestId))
    .orderBy(desc(propertySearchProposals.createdAt));
}

// ---- Activity Logs ----

function detectDeviceType(userAgent?: string): "mobile" | "pc" {
  if (!userAgent) return "pc";
  return /Mobile|Android|iPhone|iPad|iPod/i.test(userAgent) ? "mobile" : "pc";
}

export async function logActivity(
  userId: number,
  action: string,
  detail?: string,
  userAgent?: string
) {
  const db = await getDb();
  if (!db) return;
  const activityAt = new Date();
  await db.insert(activityLogs).values({
    userId,
    action,
    detail: detail ?? null,
    deviceType: detectDeviceType(userAgent),
    createdAt: activityAt,
  });
  // A recorded operation is also an unambiguous use of the service, so keep
  // the user summary consistent with the operation log.
  await db
    .update(users)
    .set({ lastActiveAt: activityAt })
    .where(eq(users.id, userId));
}

export async function getLatestActivityAt(userId: number, action: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ createdAt: activityLogs.createdAt })
    .from(activityLogs)
    .where(and(eq(activityLogs.userId, userId), eq(activityLogs.action, action)))
    .orderBy(desc(activityLogs.createdAt))
    .limit(1);
  return rows[0]?.createdAt ?? null;
}

export async function savePublicPageEvents(events: Array<{
  visitorHash: string;
  eventType: string;
  propertyId?: number | null;
  searchKeyword?: string | null;
  resultCount?: number | null;
  referrerDomain?: string | null;
  userAgent?: string;
}>) {
  const db = await getDb();
  if (!db || events.length === 0) return;
  await db.insert(publicPageEvents).values(events.map(event => ({
    visitorHash: event.visitorHash,
    eventType: event.eventType,
    propertyId: event.propertyId ?? null,
    searchKeyword: event.searchKeyword ?? null,
    resultCount: event.resultCount ?? null,
    referrerDomain: event.referrerDomain ?? null,
    deviceType: detectDeviceType(event.userAgent),
  })));
}

export async function getPublicPageAnalytics() {
  const db = await getDb();
  const empty = {
    today: { visitors: 0, listViews: 0, propertyImpressions: 0, searches: 0, documentClicks: 0, inquiryClicks: 0, registrationClicks: 0, registrationRequests: 0 },
    last30Days: [] as Array<{ day: string; visitors: number; listViews: number; searches: number; documentClicks: number; inquiryClicks: number; registrationClicks: number; registrationRequests: number }>,
    popularProperties: [] as Array<{ propertyId: number; propertyName: string; impressions: number; documentClicks: number; inquiryClicks: number }>,
    popularSearches: [] as Array<{ keyword: string; count: number; averageResults: number }>,
  };
  if (!db) return empty;
  const [todayResult, dailyResult, propertiesResult, searchesResult] = await Promise.all([
    db.execute(sql`
      SELECT COUNT(DISTINCT visitorHash) AS visitors,
        SUM(eventType = 'list_view') AS listViews,
        SUM(eventType = 'property_impression') AS propertyImpressions,
        SUM(eventType = 'search') AS searches,
        SUM(eventType = 'document_click') AS documentClicks,
        SUM(eventType = 'inquiry_click') AS inquiryClicks,
        SUM(eventType = 'registration_click') AS registrationClicks,
        (SELECT COUNT(*) FROM registration_requests r WHERE r.sourcePropertyId IS NOT NULL
          AND r.createdAt >= CURRENT_DATE AND r.createdAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)) AS registrationRequests
      FROM public_page_events
      WHERE createdAt >= CURRENT_DATE AND createdAt < DATE_ADD(CURRENT_DATE, INTERVAL 1 DAY)
    `),
    db.execute(sql`
      WITH RECURSIVE days AS (
        SELECT CURRENT_DATE AS day UNION ALL
        SELECT DATE_SUB(day, INTERVAL 1 DAY) FROM days
        WHERE day > DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
      ), daily AS (
        SELECT DATE(createdAt) AS day, COUNT(DISTINCT visitorHash) AS visitors,
          SUM(eventType = 'list_view') AS listViews, SUM(eventType = 'search') AS searches,
          SUM(eventType = 'document_click') AS documentClicks,
          SUM(eventType = 'inquiry_click') AS inquiryClicks,
          SUM(eventType = 'registration_click') AS registrationClicks
        FROM public_page_events WHERE createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(createdAt)
      ), request_daily AS (
        SELECT DATE(createdAt) AS day, COUNT(*) AS registrationRequests
        FROM registration_requests
        WHERE sourcePropertyId IS NOT NULL AND createdAt >= DATE_SUB(CURRENT_DATE, INTERVAL 29 DAY)
        GROUP BY DATE(createdAt)
      )
      SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS day,
        COALESCE(a.visitors, 0) AS visitors, COALESCE(a.listViews, 0) AS listViews,
        COALESCE(a.searches, 0) AS searches, COALESCE(a.documentClicks, 0) AS documentClicks,
        COALESCE(a.inquiryClicks, 0) AS inquiryClicks, COALESCE(a.registrationClicks, 0) AS registrationClicks,
        COALESCE(r.registrationRequests, 0) AS registrationRequests
      FROM days d LEFT JOIN daily a ON a.day = d.day LEFT JOIN request_daily r ON r.day = d.day ORDER BY d.day DESC
    `),
    db.execute(sql`
      SELECT e.propertyId, COALESCE(p.name, CONCAT('PF-', e.propertyId)) AS propertyName,
        SUM(e.eventType = 'property_impression') AS impressions,
        SUM(e.eventType = 'document_click') AS documentClicks,
        SUM(e.eventType = 'inquiry_click') AS inquiryClicks
      FROM public_page_events e LEFT JOIN properties p ON p.id = e.propertyId
      WHERE e.propertyId IS NOT NULL AND e.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY e.propertyId, p.name ORDER BY documentClicks DESC, inquiryClicks DESC, impressions DESC LIMIT 20
    `),
    db.execute(sql`
      SELECT searchKeyword AS keyword, COUNT(*) AS count, ROUND(AVG(resultCount), 1) AS averageResults
      FROM public_page_events
      WHERE eventType = 'search' AND searchKeyword IS NOT NULL AND searchKeyword <> ''
        AND createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY searchKeyword ORDER BY count DESC, searchKeyword LIMIT 20
    `),
  ]);
  const rows = (result: any) => (result?.[0] ?? []) as any[];
  const today = rows(todayResult)[0] ?? {};
  return {
    today: {
      visitors: Number(today.visitors ?? 0), listViews: Number(today.listViews ?? 0), propertyImpressions: Number(today.propertyImpressions ?? 0),
      searches: Number(today.searches ?? 0), documentClicks: Number(today.documentClicks ?? 0), inquiryClicks: Number(today.inquiryClicks ?? 0), registrationClicks: Number(today.registrationClicks ?? 0), registrationRequests: Number(today.registrationRequests ?? 0),
    },
    last30Days: rows(dailyResult).map(row => ({ day: String(row.day), visitors: Number(row.visitors), listViews: Number(row.listViews), searches: Number(row.searches), documentClicks: Number(row.documentClicks), inquiryClicks: Number(row.inquiryClicks), registrationClicks: Number(row.registrationClicks), registrationRequests: Number(row.registrationRequests) })),
    popularProperties: rows(propertiesResult).map(row => ({ propertyId: Number(row.propertyId), propertyName: String(row.propertyName), impressions: Number(row.impressions), documentClicks: Number(row.documentClicks), inquiryClicks: Number(row.inquiryClicks) })),
    popularSearches: rows(searchesResult).map(row => ({ keyword: String(row.keyword), count: Number(row.count), averageResults: Number(row.averageResults ?? 0) })),
  };
}

/** 一般公開用物件概要書のURL発行・閲覧・ダウンロード集計。 */
export async function getPublicPropertyDocumentAnalytics() {
  const db = await getDb();
  const emptyPeriod = { issued: 0, viewed: 0, downloads: 0, uniqueEmails: 0, gasIssued: 0, publicPageIssued: 0, unknownIssued: 0 };
  if (!db) return { today: emptyPeriod, last30Days: emptyPeriod, generatedAt: new Date() };

  const aggregatePeriod = async (days: number) => {
    const start = days === 1
      ? sql`CURRENT_DATE`
      : sql`DATE_SUB(CURRENT_DATE, INTERVAL ${days - 1} DAY)`;
    const [issuedResult, eventResult] = await Promise.all([
      db.execute(sql`
        SELECT COUNT(*) AS issued,
          COUNT(DISTINCT email) AS uniqueEmails,
          SUM(source = 'gas') AS gasIssued,
          SUM(source = 'public_page') AS publicPageIssued,
          SUM(source NOT IN ('gas', 'public_page')) AS unknownIssued
        FROM public_property_document_accesses
        WHERE createdAt >= ${start}
      `),
      db.execute(sql`
        SELECT SUM(e.eventType = 'view') AS viewed,
          SUM(e.eventType = 'download') AS downloads
        FROM public_property_document_events e
        WHERE e.createdAt >= ${start}
      `),
    ]);
    const issued = ((issuedResult as any)?.[0] ?? [])[0] ?? {};
    const events = ((eventResult as any)?.[0] ?? [])[0] ?? {};
    return {
      issued: Number(issued.issued ?? 0),
      viewed: Number(events.viewed ?? 0),
      downloads: Number(events.downloads ?? 0),
      uniqueEmails: Number(issued.uniqueEmails ?? 0),
      gasIssued: Number(issued.gasIssued ?? 0),
      publicPageIssued: Number(issued.publicPageIssued ?? 0),
      unknownIssued: Number(issued.unknownIssued ?? 0),
    };
  };

  const [today, last30Days] = await Promise.all([aggregatePeriod(1), aggregatePeriod(30)]);
  return { today, last30Days, generatedAt: new Date() };
}

export async function getActivityLogs(limit = 200) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: activityLogs.id,
      userId: activityLogs.userId,
      action: activityLogs.action,
      detail: activityLogs.detail,
      deviceType: activityLogs.deviceType,
      createdAt: activityLogs.createdAt,
      userName: users.name,
      userCompany: users.company,
    })
    .from(activityLogs)
    .leftJoin(users, eq(activityLogs.userId, users.id))
    .orderBy(desc(activityLogs.createdAt))
    .limit(limit);
}

export async function createPropertySearchNeedLog(input: {
  userId: number;
  areas: string[];
  propertyTypes: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minArea: number | null;
  maxArea: number | null;
  resultCount: number;
}) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.insert(propertySearchNeedLogs).values(input);
  return Number(result[0].insertId);
}

export async function getPropertySearchNeedLogs(limit = 500) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: propertySearchNeedLogs.id,
      userId: propertySearchNeedLogs.userId,
      userName: users.name,
      userCompany: users.company,
      userEmail: users.email,
      areas: propertySearchNeedLogs.areas,
      propertyTypes: propertySearchNeedLogs.propertyTypes,
      minPrice: propertySearchNeedLogs.minPrice,
      maxPrice: propertySearchNeedLogs.maxPrice,
      minArea: propertySearchNeedLogs.minArea,
      maxArea: propertySearchNeedLogs.maxArea,
      resultCount: propertySearchNeedLogs.resultCount,
      createdAt: propertySearchNeedLogs.createdAt,
    })
    .from(propertySearchNeedLogs)
    .leftJoin(users, eq(propertySearchNeedLogs.userId, users.id))
    .orderBy(desc(propertySearchNeedLogs.createdAt))
    .limit(limit);
}

// ---- Terms Agreement ----

export async function agreeToTerms(userId: number) {
  const db = await getDb();
  if (!db) return false;
  const result: any = await db.execute(sql`
    UPDATE users
    SET termsAgreedAt = CURRENT_TIMESTAMP,
        termsAgreedVersion = ${CURRENT_LEGAL_VERSION}
    WHERE id = ${userId}
      AND (termsAgreedVersion IS NULL OR termsAgreedVersion <> ${CURRENT_LEGAL_VERSION})
  `);
  return Number(result?.[0]?.affectedRows ?? 0) > 0;
}

export async function logTermsAgreementCompleted(
  userId: number,
  userAgent?: string
) {
  const db = await getDb();
  if (!db) return false;
  const result: any = await db.execute(sql`
    INSERT INTO activity_logs (userId, action, detail, deviceType)
    SELECT ${userId}, 'terms_agree_complete', '規約同意後の画面表示に成功', ${detectDeviceType(userAgent)}
    FROM users
    WHERE id = ${userId}
      AND termsAgreedVersion = ${CURRENT_LEGAL_VERSION}
      AND NOT EXISTS (
        SELECT 1
        FROM activity_logs
        WHERE userId = ${userId}
          AND action = 'terms_agree_complete'
          AND createdAt >= users.termsAgreedAt
      )
  `);
  return Number(result?.[0]?.affectedRows ?? 0) > 0;
}

// ---- Admin: Delete Messages ----

export async function adminDeleteMessage(messageId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(messages).where(eq(messages.id, messageId));
}

export async function adminDeleteDmThread(
  senderId: number,
  receiverId: number,
  propertyId: number | null
) {
  const db = await getDb();
  if (!db) return;
  const cond = propertyId
    ? and(
        or(
          and(
            eq(directMessages.senderId, senderId),
            eq(directMessages.receiverId, receiverId)
          ),
          and(
            eq(directMessages.senderId, receiverId),
            eq(directMessages.receiverId, senderId)
          )
        ),
        eq(directMessages.propertyId, propertyId)
      )
    : and(
        or(
          and(
            eq(directMessages.senderId, senderId),
            eq(directMessages.receiverId, receiverId)
          ),
          and(
            eq(directMessages.senderId, receiverId),
            eq(directMessages.receiverId, senderId)
          )
        ),
        sql`${directMessages.propertyId} IS NULL`
      );
  await db.delete(directMessages).where(cond!);
}

export async function getAllDmMessagesAdmin(
  limit = 200,
  from?: Date,
  to?: Date
) {
  const db = await getDb();
  if (!db) return [];
  const senderAlias = sql`sender`.as("sender");
  const dateConditions = [
    from ? gte(directMessages.createdAt, from) : undefined,
    to ? lte(directMessages.createdAt, to) : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);
  const rows = await db
    .select({
      id: directMessages.id,
      senderId: directMessages.senderId,
      receiverId: directMessages.receiverId,
      propertyId: directMessages.propertyId,
      content: directMessages.content,
      createdAt: directMessages.createdAt,
    })
    .from(directMessages)
    .where(dateConditions.length > 0 ? and(...dateConditions) : undefined)
    .orderBy(desc(directMessages.createdAt))
    .limit(limit);

  const userIds = new Set<number>();
  const propIds = new Set<number>();
  for (const r of rows) {
    userIds.add(r.senderId);
    userIds.add(r.receiverId);
    if (r.propertyId) propIds.add(r.propertyId);
  }

  const userList =
    userIds.size > 0
      ? await db
          .select({ id: users.id, name: users.name, company: users.company })
          .from(users)
          .where(
            sql`${users.id} IN (${sql.join(
              [...userIds].map(id => sql`${id}`),
              sql`, `
            )})`
          )
      : [];
  const propList =
    propIds.size > 0
      ? await db
          .select({ id: properties.id, name: properties.name })
          .from(properties)
          .where(
            sql`${properties.id} IN (${sql.join(
              [...propIds].map(id => sql`${id}`),
              sql`, `
            )})`
          )
      : [];

  // 削除済み物件の名前をスナップショットから補完
  const foundPropIds = new Set(propList.map(p => p.id));
  const missingPropIds = [...propIds].filter(id => !foundPropIds.has(id));
  if (missingPropIds.length > 0) {
    const snapshots = await db.execute<{ propertyId: number; name: string }>(
      sql`SELECT propertyId, name FROM property_name_snapshots WHERE propertyId IN (${sql.join(
        missingPropIds.map(id => sql`${id}`),
        sql`, `
      )})`
    );
    for (const row of snapshots[0] as unknown as {
      propertyId: number;
      name: string;
    }[]) {
      propList.push({ id: row.propertyId, name: `${row.name}（削除済み）` });
    }
  }

  const userMap = new Map(userList.map(u => [u.id, u]));
  const propMap = new Map(propList.map(p => [p.id, p]));

  return rows.map(r => ({
    id: r.id,
    senderId: r.senderId,
    receiverId: r.receiverId,
    senderName: userMap.get(r.senderId)?.name ?? null,
    senderCompany: userMap.get(r.senderId)?.company ?? null,
    receiverName: userMap.get(r.receiverId)?.name ?? null,
    receiverCompany: userMap.get(r.receiverId)?.company ?? null,
    propertyId: r.propertyId,
    propertyName: r.propertyId
      ? (propMap.get(r.propertyId)?.name ?? null)
      : null,
    content: r.content,
    createdAt: r.createdAt,
  }));
}

export async function adminDeleteDm(messageId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(directMessages).where(eq(directMessages.id, messageId));
}

export async function getAllAnnouncementsAdmin() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: messages.id,
      propertyId: messages.propertyId,
      userId: messages.userId,
      content: messages.content,
      createdAt: messages.createdAt,
      userName: users.name,
      userCompany: users.company,
      propertyName: properties.name,
    })
    .from(messages)
    .leftJoin(users, eq(messages.userId, users.id))
    .leftJoin(properties, eq(messages.propertyId, properties.id))
    .where(eq(messages.type, "announcement"))
    .orderBy(desc(messages.createdAt));
}

// ---- Generated Documents ----

export async function saveGeneratedDocument(data: {
  userId: number;
  propertyId: number;
  title: string;
  htmlContent: string;
  attachmentIds: number[];
}) {
  const db = await getDb();
  if (!db) return;
  await db.insert(generatedDocuments).values(data);
  await db.execute(sql`
    INSERT INTO property_document_events
      (userId, propertyId, generationCount, firstGeneratedAt, lastGeneratedAt)
    VALUES (${data.userId}, ${data.propertyId}, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON DUPLICATE KEY UPDATE
      generationCount = generationCount + 1,
      lastGeneratedAt = CURRENT_TIMESTAMP
  `);
}

export async function listGeneratedDocuments(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const docs = await db
    .select({
      id: generatedDocuments.id,
      propertyId: generatedDocuments.propertyId,
      title: generatedDocuments.title,
      attachmentIds: generatedDocuments.attachmentIds,
      createdAt: generatedDocuments.createdAt,
      propertyName: properties.name,
    })
    .from(generatedDocuments)
    .leftJoin(properties, eq(generatedDocuments.propertyId, properties.id))
    .where(
      and(
        eq(generatedDocuments.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM property_exclusions pe WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId})`
      )
    )
    .orderBy(desc(generatedDocuments.createdAt));

  const allIds = docs.flatMap(d => (d.attachmentIds as number[] | null) ?? []);
  let fileMap = new Map<number, string>();
  if (allIds.length > 0) {
    const files = await db
      .select({ id: propertyFiles.id, name: propertyFiles.name })
      .from(propertyFiles)
      .where(
        sql`${propertyFiles.id} IN (${sql.join(
          allIds.map(id => sql`${id}`),
          sql`, `
        )})`
      );
    fileMap = new Map(files.map(f => [f.id, f.name]));
  }

  return docs.map(d => ({
    ...d,
    attachmentNames: ((d.attachmentIds as number[] | null) ?? []).map(id => ({
      id,
      name: fileMap.get(id) ?? `ファイル#${id}`,
    })),
  }));
}

export async function getGeneratedDocumentHtml(id: number, userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ htmlContent: generatedDocuments.htmlContent })
    .from(generatedDocuments)
    .innerJoin(properties, eq(generatedDocuments.propertyId, properties.id))
    .where(
      and(
        eq(generatedDocuments.id, id),
        eq(generatedDocuments.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM property_exclusions pe WHERE pe.propertyId = ${properties.id} AND pe.userId = ${userId})`
      )
    )
    .limit(1);
  return rows[0]?.htmlContent ?? null;
}

export async function deleteGeneratedDocument(id: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .delete(generatedDocuments)
    .where(
      and(eq(generatedDocuments.id, id), eq(generatedDocuments.userId, userId))
    );
}

export async function deleteExpiredDocuments() {
  const db = await getDb();
  if (!db) return 0;
  const cutoff = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const result = await db
    .delete(generatedDocuments)
    .where(lt(generatedDocuments.createdAt, cutoff));
  return (result[0] as any).affectedRows ?? 0;
}

// ---- DM Read Status ----

export async function markDmAsRead(
  userId: number,
  partnerId: number,
  propertyId: number | null
) {
  const db = await getDb();
  if (!db) return;
  const propCond = propertyId
    ? and(
        eq(dmReadStatus.userId, userId),
        eq(dmReadStatus.partnerId, partnerId),
        eq(dmReadStatus.propertyId, propertyId)
      )
    : and(
        eq(dmReadStatus.userId, userId),
        eq(dmReadStatus.partnerId, partnerId),
        sql`${dmReadStatus.propertyId} IS NULL`
      );
  const existing = await db
    .select()
    .from(dmReadStatus)
    .where(propCond!)
    .limit(1);
  if (existing.length > 0) {
    await db
      .update(dmReadStatus)
      .set({ lastReadAt: new Date() })
      .where(propCond!);
  } else {
    await db
      .insert(dmReadStatus)
      .values({ userId, partnerId, propertyId, lastReadAt: new Date() });
  }
  await db.execute(sql`
    DELETE FROM dm_notification_batches
    WHERE receiverId = ${userId}
      AND senderId = ${partnerId}
      AND propertyKey = ${propertyId ?? 0}
  `);
}

export async function getUnreadDmCounts(): Promise<
  { userId: number; email: string; unreadCount: number }[]
> {
  const db = await getDb();
  if (!db) return [];

  const activeUsers = await db
    .select({ id: users.id, email: users.email, notifyDm: users.notifyDm })
    .from(users)
    .where(eq(users.status, "active"));

  const results: { userId: number; email: string; unreadCount: number }[] = [];

  for (const u of activeUsers) {
    const allDms = await db
      .select({
        senderId: directMessages.senderId,
        propertyId: directMessages.propertyId,
        createdAt: directMessages.createdAt,
      })
      .from(directMessages)
      .where(eq(directMessages.receiverId, u.id))
      .orderBy(desc(directMessages.createdAt));

    const readStatuses = await db
      .select()
      .from(dmReadStatus)
      .where(eq(dmReadStatus.userId, u.id));
    const exitedKeys = await getExitedDmKeys(u.id);
    const unread = countUnreadDmForReminder(allDms, readStatuses, exitedKeys);

    if (unread > 0) {
      results.push({ userId: u.id, email: u.email, unreadCount: unread });
    }
  }

  return results;
}

export async function saveBroadcastLog(data: {
  subject: string;
  message: string;
  imageUrl?: string;
  audience?: "all" | "propertyOwners";
  emailSent: number;
  emailTotal: number;
  lineSent: boolean;
  sentAt?: Date;
}) {
  const db = await getDb();
  if (!db) return;
  await db.insert(broadcastLogs).values({
    subject: data.subject,
    message: data.message,
    imageUrl: data.imageUrl ?? null,
    audience: data.audience ?? "all",
    emailSent: data.emailSent,
    emailTotal: data.emailTotal,
    lineSent: data.lineSent ? 1 : 0,
    ...(data.sentAt ? { sentAt: data.sentAt } : {}),
  });
}

export async function getBroadcastLogs() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(broadcastLogs)
    .orderBy(desc(broadcastLogs.sentAt))
    .limit(50);
}

export async function getBroadcastLogsForUser(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: broadcastLogs.id,
      subject: broadcastLogs.subject,
      message: broadcastLogs.message,
      imageUrl: broadcastLogs.imageUrl,
      sentAt: broadcastLogs.sentAt,
      readId: announcementReads.id,
    })
    .from(broadcastLogs)
    .leftJoin(
      announcementReads,
      and(
        eq(announcementReads.broadcastLogId, broadcastLogs.id),
        eq(announcementReads.userId, userId)
      )
    )
    .orderBy(desc(broadcastLogs.sentAt))
    .limit(50);
  return rows.map(row => ({ ...row, isRead: row.readId !== null }));
}

export async function getUnreadAnnouncementCount(userId: number) {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ value: count() })
    .from(broadcastLogs)
    .leftJoin(
      announcementReads,
      and(
        eq(announcementReads.broadcastLogId, broadcastLogs.id),
        eq(announcementReads.userId, userId)
      )
    )
    .where(isNull(announcementReads.id));
  return Number(row?.value ?? 0);
}

export async function markAnnouncementRead(
  userId: number,
  broadcastLogId: number
) {
  const db = await getDb();
  if (!db) return;
  await db
    .insert(announcementReads)
    .values({ userId, broadcastLogId })
    .onDuplicateKeyUpdate({ set: { readAt: new Date() } });
}

export async function createBroadcastSchedule(data: {
  subject: string;
  message: string;
  lineMessage?: string | null;
  imageUrl?: string | null;
  skipLine?: boolean;
  skipEmail?: boolean;
  scheduledAt: Date;
}) {
  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL!);
    await conn.execute(
      `INSERT INTO broadcast_schedules (subject, message, lineMessage, imageUrl, skipLine, skipEmail, scheduledAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.subject,
        data.message,
        data.lineMessage ?? null,
        data.imageUrl ?? null,
        data.skipLine ? 1 : 0,
        data.skipEmail ? 1 : 0,
        data.scheduledAt,
      ]
    );
  } finally {
    await conn?.end();
  }
}

export async function listBroadcastSchedules() {
  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL!);
    const [rows] = (await conn.execute(
      `SELECT * FROM broadcast_schedules ORDER BY scheduledAt DESC LIMIT 50`
    )) as any[];
    return rows as any[];
  } finally {
    await conn?.end();
  }
}

export async function getPendingBroadcastSchedules() {
  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL!);
    const [rows] = (await conn.execute(
      `SELECT * FROM broadcast_schedules WHERE status = 'pending' AND scheduledAt <= NOW()`
    )) as any[];
    return rows as any[];
  } finally {
    await conn?.end();
  }
}

export async function updateBroadcastScheduleStatus(
  id: number,
  status: string
) {
  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL!);
    await conn.execute(
      `UPDATE broadcast_schedules SET status = ? WHERE id = ?`,
      [status, id]
    );
  } finally {
    await conn?.end();
  }
}

export async function incrementViewCount(propertyId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await Promise.all([
    db
      .update(properties)
      .set({ viewCount: sql`viewCount + 1` })
      .where(eq(properties.id, propertyId)),
    db.insert(propertyViewEvents).values({ propertyId, userId }),
  ]);
}

export async function getTopViewedProperties(limit = 20) {
  const db = await getDb();
  if (!db) return [];
  const viewCountSub = db
    .select({
      propertyId: propertyViewEvents.propertyId,
      uniqueViewers:
        sql<number>`COUNT(DISTINCT ${propertyViewEvents.userId})`.as(
          "uniqueViewers"
        ),
    })
    .from(propertyViewEvents)
    .groupBy(propertyViewEvents.propertyId)
    .as("ranking_view_count");
  return db
    .select({
      id: properties.id,
      name: properties.name,
      type: properties.type,
      address: properties.address,
      price: properties.price,
      priceNegotiable: properties.priceNegotiable,
      viewCount: properties.viewCount,
      uniqueViewerCount:
        sql<number>`COALESCE(${viewCountSub.uniqueViewers}, 0)`.as(
          "uniqueViewerCount"
        ),
      published: properties.published,
      createdAt: properties.createdAt,
      ownerName: users.name,
      ownerCompany: users.company,
    })
    .from(properties)
    .leftJoin(users, eq(properties.userId, users.id))
    .leftJoin(viewCountSub, eq(properties.id, viewCountSub.propertyId))
    .where(eq(properties.deleted, 0))
    .orderBy(desc(properties.viewCount))
    .limit(limit);
}

export async function saveSearchLog(
  userId: number,
  searchType: "keyword" | "ai",
  query: string,
  resultCount: number
) {
  try {
    const db = await getDb();
    if (!db) throw new Error("DB not available");
    const normalizedQuery = query.trim().slice(0, 500);
    const result: any = await db.execute(sql`
      INSERT INTO search_logs (userId, searchType, query, resultCount)
      SELECT ${userId}, ${searchType}, ${normalizedQuery}, ${resultCount}
      WHERE NOT EXISTS (
        SELECT 1
        FROM search_logs
        WHERE userId = ${userId}
          AND searchType = ${searchType}
          AND query = ${normalizedQuery}
          AND resultCount = ${resultCount}
          AND createdAt >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE)
      )
    `);
    const saved = Number(result?.[0]?.affectedRows ?? 0) > 0;
    console.log(
      `[saveSearchLog] ${saved ? "OK" : "SKIP_DUPLICATE"} userId=${userId} query="${normalizedQuery}"`
    );
    return saved;
  } catch (e: any) {
    console.error("[saveSearchLog] error:", e.message);
    return false;
  }
}

export async function getSearchLogs(limit = 100) {
  try {
    const db = await getDb();
    if (!db) return [];
    const result = (await db.execute(
      sql`SELECT sl.id, sl.searchType, sl.query, sl.resultCount, sl.createdAt, u.name AS userName, u.company AS userCompany FROM search_logs sl LEFT JOIN users u ON sl.userId = u.id ORDER BY sl.createdAt DESC LIMIT ${limit}`
    )) as unknown as any[][];
    const rows = result[0] ?? result;
    console.log(
      `[getSearchLogs] rows=${Array.isArray(rows) ? rows.length : "?"}`
    );
    return rows as any[];
  } catch (e: any) {
    console.error("[getSearchLogs] error:", e.message);
    return [];
  }
}

export async function clearSearchLogs() {
  try {
    const db = await getDb();
    if (!db) return;
    await db.execute(sql`DELETE FROM search_logs`);
    console.log("[clearSearchLogs] all rows deleted");
  } catch (e: any) {
    console.error("[clearSearchLogs] error:", e.message);
  }
}

export async function getSearchRanking(limit = 20) {
  try {
    const db = await getDb();
    if (!db) return [];
    const result = (await db.execute(
      sql`SELECT query, searchType, COUNT(*) AS searchCount, AVG(resultCount) AS avgResults FROM search_logs GROUP BY query, searchType ORDER BY searchCount DESC LIMIT ${limit}`
    )) as unknown as any[][];
    const rows = result[0] ?? result;
    return rows as any[];
  } catch (e: any) {
    console.error("[getSearchRanking] error:", e.message);
    return [];
  }
}

export async function createPropertyPublishSchedulerProbe(
  adminUserId: number,
  taskUid: string,
  scheduledAt: Date
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`INSERT INTO property_publish_scheduler_probes
    (adminUserId, taskUid, scheduledAt, status)
    VALUES (${adminUserId}, ${taskUid}, ${scheduledAt}, 'pending')`);
}

export async function markPropertyPublishSchedulerProbeExecuted(taskUid: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`UPDATE property_publish_scheduler_probes
    SET status = 'executed', executedAt = NOW()
    WHERE taskUid = ${taskUid} AND status = 'pending'`);
}

export async function executeDuePropertyPublishSchedulerProbes() {
  const db = await getDb();
  if (!db) return 0;
  const result: any = await db.execute(sql`UPDATE property_publish_scheduler_probes
    SET status = 'executed', executedAt = NOW()
    WHERE status = 'pending' AND scheduledAt <= NOW()`);
  return Number(result?.[0]?.affectedRows ?? 0);
}

export async function listPropertyPublishSchedulerProbes() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`SELECT id, taskUid, scheduledAt, status, executedAt, createdAt
    FROM property_publish_scheduler_probes ORDER BY id DESC LIMIT 10`);
  return result[0] as unknown as Array<{
    id: number;
    taskUid: string;
    scheduledAt: Date;
    status: string;
    executedAt: Date | null;
    createdAt: Date;
  }>;
}

export async function getCurrentPropertySearchRequests() {
 const db=await getDb();if(!db)throw new Error("Database not available");
 return db.select().from(propertySearchRequests).where(and(inArray(propertySearchRequests.status,["active","negotiating"]),eq(propertySearchRequests.adminHidden,0),sql`${propertySearchRequests.publishedAt} IS NOT NULL`,sql`${propertySearchRequests.expiresAt} > NOW()`)).orderBy(desc(propertySearchRequests.publishedAt));
}
export async function claimWeeklyPropertySearch(weekStart:string,userId:number) {
 const db=await getDb();if(!db)throw new Error("Database not available");
 const result=await db.execute(sql`INSERT IGNORE INTO weekly_property_search_deliveries (weekStart,userId) VALUES (${weekStart},${userId})`);
 return (result[0] as any).affectedRows===1;
}
export async function completeWeeklyPropertySearch(weekStart:string,userId:number,sent:boolean) {
 const db=await getDb();if(!db)throw new Error("Database not available");
 await db.execute(sql`UPDATE weekly_property_search_deliveries SET status=${sent?'sent':'error'} WHERE weekStart=${weekStart} AND userId=${userId}`);
}

/** Public projection deliberately excludes member identity and all free-form text. */
export async function listPublicPropertySearchRequests(id?: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({
    id: propertySearchRequests.id, areas: propertySearchRequests.areas, propertyTypes: propertySearchRequests.propertyTypes,
    minPrice: propertySearchRequests.minPrice, maxPrice: propertySearchRequests.maxPrice, minArea: propertySearchRequests.minArea, maxArea: propertySearchRequests.maxArea,
    publicListingSource: propertySearchRequests.publicListingSource, publicListingConsent: propertySearchRequests.publicListingConsent, publicListingConsentVersion: propertySearchRequests.publicListingConsentVersion,
    publicListingConsentedAt: propertySearchRequests.publicListingConsentedAt, status: propertySearchRequests.status, adminHidden: propertySearchRequests.adminHidden,
    expiresAt: propertySearchRequests.expiresAt, ownerStatus: users.status, ownerVerified: users.verified,
  }).from(propertySearchRequests).innerJoin(users, eq(propertySearchRequests.userId, users.id))
    .where(and(eq(propertySearchRequests.publicListingConsent, 1), eq(propertySearchRequests.publicListingConsentVersion, PUBLIC_RECRUITMENT_CONSENT_VERSION),
      or(eq(propertySearchRequests.publicListingSource, "operator-rollout"), isNotNull(propertySearchRequests.publicListingConsentedAt)),
      eq(propertySearchRequests.adminHidden, 0), inArray(propertySearchRequests.status, ["active", "negotiating"]), gt(propertySearchRequests.expiresAt, new Date()), eq(users.status, "active"), eq(users.verified, 1),
      id === undefined ? undefined : eq(propertySearchRequests.id, id)))
    .orderBy(desc(propertySearchRequests.publishedAt)).limit(id === undefined ? 100 : 1);
  return rows.filter(row => isPublicRecruitmentEligible(row)).map(publicRecruitmentSummary);
}

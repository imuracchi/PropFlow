import {
  bigint,
  datetime,
  double,
  int,
  index,
  json,
  longtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  tinyint,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  sessionVersion: int("sessionVersion").default(0).notNull(),
  name: text("name"),
  company: text("company"),
  phone: varchar("phone", { length: 32 }),
  fax: varchar("fax", { length: 32 }),
  zipCode: varchar("zipCode", { length: 10 }),
  address: text("address"),
  url: varchar("url", { length: 500 }),
  businessHours: varchar("businessHours", { length: 255 }),
  holidays: varchar("holidays", { length: 255 }),
  bio: text("bio"),
  license: varchar("license", { length: 128 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  logoBase64: longtext("logoBase64"),
  businessCardBase64: longtext("businessCardBase64"),
  role: mysqlEnum("role", ["user", "admin", "management"])
    .default("user")
    .notNull(),
  plan: mysqlEnum("plan", ["standard", "gold", "platinum"])
    .default("standard")
    .notNull(),
  status: mysqlEnum("status", ["pending", "active", "suspended"])
    .default("active")
    .notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  lastActiveAt: timestamp("lastActiveAt"),
  termsAgreedAt: timestamp("termsAgreedAt"),
  termsAgreedVersion: varchar("termsAgreedVersion", { length: 20 }),
  notificationPreferences: json("notificationPreferences").$type<import("../shared/notificationPreferences").NotificationPreferences>(),
  notifyNewProperty: int("notifyNewProperty").default(1).notNull(),
  notifyPropertySearch: int("notifyPropertySearch").default(1).notNull(),
  notifyDm: int("notifyDm").default(1).notNull(),
  notifyAnnounce: int("notifyAnnounce").default(1).notNull(),
  announcementExcluded: int("announcementExcluded").default(0).notNull(),
  announcementExclusionNote: text("announcementExclusionNote"),
  showCompany: int("showCompany").default(1).notNull(),
  showPhone: int("showPhone").default(1).notNull(),
  showFax: int("showFax").default(1).notNull(),
  showUrl: int("showUrl").default(1).notNull(),
  verified: int("verified").default(0).notNull(),
  lineUserId: varchar("lineUserId", { length: 100 }),
  resetToken: varchar("resetToken", { length: 128 }),
  resetTokenExpiresAt: timestamp("resetTokenExpiresAt"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const properties = mysqlTable("properties", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  address: varchar("address", { length: 500 }).notNull(),
  lotNumber: varchar("lotNumber", { length: 255 }),
  type: varchar("type", { length: 64 }).notNull(),
  status: mysqlEnum("status", ["available", "negotiating", "sold"])
    .default("available")
    .notNull(),
  price: bigint("price", { mode: "number" }),
  priceNegotiable: int("priceNegotiable").default(0).notNull(),
  estimatedYield: double("estimatedYield"),
  landArea: double("landArea"),
  buildingArea: double("buildingArea"),
  transport: text("transport"),
  landCategory: varchar("landCategory", { length: 64 }),
  rights: varchar("rights", { length: 64 }),
  structure: varchar("structure", { length: 128 }),
  buildingAge: varchar("buildingAge", { length: 64 }),
  zoning: text("zoning"),
  fireProtection: varchar("fireProtection", { length: 128 }),
  access: text("access"),
  remarks: text("remarks"),
  transactionFlow: text("transactionFlow"),
  negotiation: varchar("negotiation", { length: 32 }).default("固定").notNull(),
  comment: text("comment"),
  heightDistrict: text("heightDistrict"),
  otherRestrictions: text("otherRestrictions"),
  socialIntroduction: text("socialIntroduction"),
  faqs: json("faqs").$type<{ q: string; a: string }[]>(),
  files: json("files").$type<{ name: string; size: number }[]>(),
  viewCount: int("viewCount").default(0).notNull(),
  dealPrice: bigint("dealPrice", { mode: "number" }),
  soldAt: timestamp("soldAt"),
  deleted: int("deleted").default(0).notNull(),
  ownerDeletedAt: timestamp("ownerDeletedAt"),
  published: int("published").default(1).notNull(),
  publishedAt: timestamp("publishedAt"),
  scheduledPublishAt: timestamp("scheduledPublishAt"),
  scheduleCronTaskUid: varchar("scheduleCronTaskUid", { length: 65 }),
  scheduledPublishNotify: int("scheduledPublishNotify").default(1).notNull(),
  scheduledPublishCreatedAt: timestamp("scheduledPublishCreatedAt"),
  visibilityScope: varchar("visibilityScope", { length: 20 })
    .default("public")
    .notNull(),
  proposalTargetUserId: int("proposalTargetUserId"),
  proposalRequestId: int("proposalRequestId"),
  externalListingConsent: int("externalListingConsent").default(0).notNull(),
  externalPriceVisible: int("externalPriceVisible").default(0).notNull(),
  externalListingConsentedAt: timestamp("externalListingConsentedAt"),
  externalListingConsentVersion: varchar("externalListingConsentVersion", { length: 20 }),
  lineNotifiedAt: timestamp("lineNotifiedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({
  scheduleCronTaskUidIdx: index("idx_properties_schedule_cron_task_uid").on(
    table.scheduleCronTaskUid
  ),
}));

export type Property = typeof properties.$inferSelect;
export type InsertProperty = typeof properties.$inferInsert;

export const messages = mysqlTable("messages", {
  id: int("id").autoincrement().primaryKey(),
  propertyId: int("propertyId").notNull(),
  userId: int("userId").notNull(),
  content: text("content").notNull(),
  attachment: varchar("attachment", { length: 500 }),
  type: mysqlEnum("type", ["message", "announcement", "system"])
    .default("message")
    .notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Message = typeof messages.$inferSelect;
export type InsertMessage = typeof messages.$inferInsert;

export const propertyFiles = mysqlTable("property_files", {
  id: int("id").autoincrement().primaryKey(),
  propertyId: int("propertyId").notNull(),
  name: varchar("name", { length: 500 }).notNull(),
  size: int("size").notNull(),
  contentBase64: longtext("contentBase64").notNull(),
  category: mysqlEnum("category", ["document", "photo"])
    .default("document")
    .notNull(),
  visible: int("visible").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const externalFileShares = mysqlTable(
  "external_file_shares",
  {
    id: int("id").autoincrement().primaryKey(),
    propertyId: int("propertyId").notNull(),
    fileId: int("fileId").notNull(),
    fileIdsJson: text("fileIdsJson").notNull(),
    ownerId: int("ownerId").notNull(),
    recipientEmail: varchar("recipientEmail", { length: 320 }),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    revokedAt: timestamp("revokedAt"),
    viewCount: int("viewCount").default(0).notNull(),
    lastViewedAt: timestamp("lastViewedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    tokenUnique: uniqueIndex("uq_external_file_shares_token").on(table.tokenHash),
    ownerPropertyIdx: index("idx_external_file_shares_owner_property").on(table.ownerId, table.propertyId),
    fileIdx: index("idx_external_file_shares_file").on(table.fileId),
  })
);

export const externalFileShareAccesses = mysqlTable(
  "external_file_share_accesses",
  {
    id: int("id").autoincrement().primaryKey(),
    shareId: int("shareId").notNull(),
    email: varchar("email", { length: 320 }).notNull(),
    accessTokenHash: varchar("accessTokenHash", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    acceptedAt: timestamp("acceptedAt").defaultNow().notNull(),
    lastAccessedAt: timestamp("lastAccessedAt"),
    accessCount: int("accessCount").default(0).notNull(),
  },
  table => ({
    tokenUnique: uniqueIndex("uq_external_file_share_access_token").on(table.accessTokenHash),
    shareIdx: index("idx_external_file_share_access_share").on(table.shareId),
  })
);

export const publicPropertyDocumentAccesses = mysqlTable(
  "public_property_document_accesses",
  {
    id: int("id").autoincrement().primaryKey(),
    propertyId: int("propertyId").notNull(),
    email: varchar("email", { length: 320 }).notNull(),
    source: varchar("source", { length: 32 }).default("unknown").notNull(),
    accessTokenHash: varchar("accessTokenHash", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    viewedAt: timestamp("viewedAt"),
    viewCount: int("viewCount").default(0).notNull(),
    downloadedAt: timestamp("downloadedAt"),
    downloadCount: int("downloadCount").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    tokenUnique: uniqueIndex("uq_public_property_document_access_token").on(table.accessTokenHash),
    propertyCreatedIdx: index("idx_public_property_document_property_created").on(table.propertyId, table.createdAt),
  })
);

export const publicPropertyDocumentEvents = mysqlTable(
  "public_property_document_events",
  {
    id: int("id").autoincrement().primaryKey(),
    accessId: int("accessId").notNull(),
    eventType: varchar("eventType", { length: 16 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    createdTypeIdx: index("idx_public_property_document_events_created_type").on(table.createdAt, table.eventType),
    accessIdx: index("idx_public_property_document_events_access").on(table.accessId),
  })
);

export const directMessages = mysqlTable(
  "direct_messages",
  {
    id: int("id").autoincrement().primaryKey(),
    senderId: int("senderId").notNull(),
    receiverId: int("receiverId").notNull(),
    propertyId: int("propertyId"),
    content: text("content").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    attentionIdx: index("idx_direct_messages_attention").on(
      table.createdAt,
      table.propertyId,
      table.senderId
    ),
  })
);

export const dmMessageReactions = mysqlTable(
  "dm_message_reactions",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    userId: int("userId").notNull(),
    reaction: mysqlEnum("reaction", ["request", "handle", "thanks"]).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    messageUserUnique: uniqueIndex("uq_dm_message_reactions_message_user").on(table.messageId, table.userId),
    userIdx: index("idx_dm_message_reactions_user").on(table.userId),
  })
);

export const dmAttachments = mysqlTable(
  "dm_attachments",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId").notNull(),
    uploaderId: int("uploaderId").notNull(),
    objectKey: varchar("objectKey", { length: 500 }).notNull(),
    fileName: varchar("fileName", { length: 255 }).notNull(),
    mimeType: varchar("mimeType", { length: 64 }).notNull(),
    size: int("size").notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    deletedAt: timestamp("deletedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    messageIdx: index("idx_dm_attachments_message").on(table.messageId),
    expiryIdx: index("idx_dm_attachments_expiry").on(table.deletedAt, table.expiresAt),
    uploaderCreatedIdx: index("idx_dm_attachments_uploader_created").on(table.uploaderId, table.createdAt),
  })
);

export const dmReadStatus = mysqlTable("dm_read_status", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  partnerId: int("partnerId").notNull(),
  propertyId: int("propertyId"),
  lastReadAt: timestamp("lastReadAt").defaultNow().notNull(),
  flagged: int("flagged").default(0).notNull(),
  contactShared: int("contactShared").default(0).notNull(),
});

export const registrationTokens = mysqlTable("registration_tokens", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 320 }).notNull(),
  token: varchar("token", { length: 128 }).notNull().unique(),
  expiresAt: timestamp("expiresAt").notNull(),
  used: int("used").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const registrationRequests = mysqlTable(
  "registration_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    company: varchar("company", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    fax: varchar("fax", { length: 32 }),
    zipCode: varchar("zipCode", { length: 10 }),
    address: text("address"),
    url: varchar("url", { length: 500 }),
    license: varchar("license", { length: 128 }),
    sourcePropertyId: int("sourcePropertyId"),
    sourceIntent: varchar("sourceIntent", { length: 20 }),
    businessCardBase64: longtext("businessCardBase64").notNull(),
      businessCardMimeType: varchar("businessCardMimeType", { length: 64 })
        .default("image/jpeg")
        .notNull(),
      termsAgreedAt: timestamp("termsAgreedAt"),
      termsAgreedVersion: varchar("termsAgreedVersion", { length: 20 }),
    status: mysqlEnum("status", [
      "pending",
      "approved",
      "rejected",
      "completed",
    ])
      .default("pending")
      .notNull(),
    reviewedBy: int("reviewedBy"),
    reviewedAt: timestamp("reviewedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => ({
    statusCreatedIdx: index("idx_registration_requests_status_created").on(
      table.status,
      table.createdAt
    ),
    emailIdx: index("idx_registration_requests_email").on(table.email),
  })
);

export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  endpoint: varchar("endpoint", { length: 500 }).notNull(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const chatExits = mysqlTable("chat_exits", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  propertyId: int("propertyId"),
  dmPartnerId: int("dmPartnerId"),
  dmPropertyId: int("dmPropertyId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const propertyMemos = mysqlTable("property_memos", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  propertyId: int("propertyId").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const buyerPreferences = mysqlTable("buyer_preferences", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  areas: json("areas").$type<string[]>(),
  types: json("types").$type<string[]>(),
  minPrice: bigint("minPrice", { mode: "number" }),
  maxPrice: bigint("maxPrice", { mode: "number" }),
  minLandArea: double("minLandArea"),
  maxLandArea: double("maxLandArea"),
  stations: text("stations"),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const propertySearchRequests = mysqlTable("property_search_requests", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  areas: json("areas").$type<string[]>().notNull(),
  propertyTypes: json("propertyTypes").$type<string[]>().notNull(),
  minPrice: bigint("minPrice", { mode: "number" }),
  maxPrice: bigint("maxPrice", { mode: "number" }),
  minArea: double("minArea"),
  maxArea: double("maxArea"),
  purpose: varchar("purpose", { length: 64 }),
  purchaseTiming: varchar("purchaseTiming", { length: 128 }),
  conditions:
    json("conditions").$type<Record<string, string | number | null>>(),
  notes: text("notes"),
  publicListingSource: varchar("publicListingSource", { length: 24 }).default("member").notNull(),
  publicListingConsent: int("publicListingConsent").default(0).notNull(),
  publicListingConsentedAt: datetime("publicListingConsentedAt"),
  publicListingConsentVersion: varchar("publicListingConsentVersion", { length: 20 }),
  anonymous: int("anonymous").default(1).notNull(),
  adminHidden: int("adminHidden").default(0).notNull(),
  status: mysqlEnum("status", ["draft", "active", "negotiating", "closed"])
    .default("active")
    .notNull(),
  publishedAt: datetime("publishedAt"),
  expiresAt: datetime("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const propertySearchProposals = mysqlTable("property_search_proposals", {
  id: int("id").autoincrement().primaryKey(),
  requestId: int("requestId").notNull(),
  userId: int("userId").notNull(),
  propertyId: int("propertyId"),
  message: text("message").notNull(),
  status: mysqlEnum("status", ["proposed", "accepted", "declined"])
    .default("proposed")
    .notNull(),
  viewedAt: datetime("viewedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const propertySearchDigestDeliveries = mysqlTable(
  "property_search_digest_deliveries",
  {
    digestDate: varchar("digestDate", { length: 10 }).primaryKey(),
    requestCount: int("requestCount").default(0).notNull(),
    recipientCount: int("recipientCount").default(0).notNull(),
    sentCount: int("sentCount").default(0).notNull(),
    status: varchar("status", { length: 20 }).default("sending").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    completedAt: timestamp("completedAt"),
  }
);

export const activityLogs = mysqlTable("activity_logs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  action: varchar("action", { length: 64 }).notNull(),
  detail: text("detail"),
  deviceType: varchar("deviceType", { length: 10 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const publicPageEvents = mysqlTable(
  "public_page_events",
  {
    id: int("id").autoincrement().primaryKey(),
    visitorHash: varchar("visitorHash", { length: 64 }).notNull(),
    eventType: varchar("eventType", { length: 32 }).notNull(),
    propertyId: int("propertyId"),
    searchKeyword: varchar("searchKeyword", { length: 200 }),
    resultCount: int("resultCount"),
    referrerDomain: varchar("referrerDomain", { length: 255 }),
    deviceType: varchar("deviceType", { length: 10 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    createdTypeIdx: index("idx_public_page_events_created_type").on(table.createdAt, table.eventType),
    propertyCreatedIdx: index("idx_public_page_events_property_created").on(table.propertyId, table.createdAt),
    visitorCreatedIdx: index("idx_public_page_events_visitor_created").on(table.visitorHash, table.createdAt),
  })
);

export const generatedDocuments = mysqlTable("generated_documents", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  propertyId: int("propertyId").notNull(),
  title: varchar("title", { length: 500 }).notNull(),
  htmlContent: longtext("htmlContent").notNull(),
  attachmentIds: json("attachmentIds").$type<number[]>(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

// PDF本体は期限後に削除されるため、作成行動だけを興味データとして永続化する
export const propertyDocumentEvents = mysqlTable(
  "property_document_events",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    propertyId: int("propertyId").notNull(),
    generationCount: int("generationCount").notNull().default(1),
    firstGeneratedAt: timestamp("firstGeneratedAt").defaultNow().notNull(),
    lastGeneratedAt: timestamp("lastGeneratedAt").defaultNow().notNull(),
  },
  table => ({
    propertyUserIdx: uniqueIndex("uq_property_document_events_property_user").on(
      table.propertyId,
      table.userId
    ),
    propertyIdx: index("idx_property_document_events_property").on(
      table.propertyId
    ),
  })
);

export const favorites = mysqlTable(
  "favorites",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    propertyId: int("propertyId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    attentionIdx: index("idx_favorites_attention").on(
      table.createdAt,
      table.propertyId,
      table.userId
    ),
  })
);

export const propertyExclusions = mysqlTable("property_exclusions", {
  id: int("id").autoincrement().primaryKey(),
  propertyId: int("propertyId").notNull(),
  userId: int("userId").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const propertyReads = mysqlTable("property_reads", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  propertyId: int("propertyId").notNull(),
  readAt: timestamp("readAt").defaultNow().notNull(),
});

export const propertyViewEvents = mysqlTable(
  "property_view_events",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    propertyId: int("propertyId").notNull(),
    viewedAt: timestamp("viewedAt").defaultNow().notNull(),
  },
  table => ({
    propertyViewedAtIdx: index("idx_property_view_events_property_viewed").on(
      table.propertyId,
      table.viewedAt
    ),
    userViewedAtIdx: index("idx_property_view_events_user_viewed").on(
      table.userId,
      table.viewedAt
    ),
    attentionIdx: index("idx_property_view_events_attention").on(
      table.viewedAt,
      table.propertyId,
      table.userId
    ),
  })
);

export const broadcastLogs = mysqlTable("broadcast_logs", {
  id: int("id").autoincrement().primaryKey(),
  subject: varchar("subject", { length: 500 }).notNull(),
  message: text("message").notNull(),
  imageUrl: varchar("imageUrl", { length: 500 }),
  audience: varchar("audience", { length: 32 }).default("all").notNull(),
  emailSent: int("emailSent").notNull().default(0),
  emailTotal: int("emailTotal").notNull().default(0),
  lineSent: int("lineSent").notNull().default(0),
  sentAt: timestamp("sentAt").defaultNow().notNull(),
});

export const announcementReads = mysqlTable(
  "announcement_reads",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    broadcastLogId: int("broadcastLogId").notNull(),
    readAt: timestamp("readAt").defaultNow().notNull(),
  },
  table => ({
    userBroadcastUnique: uniqueIndex("uq_announcement_reads").on(
      table.userId,
      table.broadcastLogId
    ),
  })
);

export const propertyNameSnapshots = mysqlTable("property_name_snapshots", {
  propertyId: int("propertyId").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  deletedAt: timestamp("deletedAt").defaultNow().notNull(),
});

export const searchLogs = mysqlTable("search_logs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  searchType: varchar("searchType", { length: 10 }).notNull(),
  query: varchar("query", { length: 500 }).notNull(),
  resultCount: int("resultCount").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const propertySearchNeedLogs = mysqlTable("property_search_need_logs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  areas: json("areas").$type<string[]>().notNull(),
  propertyTypes: json("propertyTypes").$type<string[]>().notNull(),
  minPrice: bigint("minPrice", { mode: "number" }),
  maxPrice: bigint("maxPrice", { mode: "number" }),
  minArea: double("minArea"),
  maxArea: double("maxArea"),
  resultCount: int("resultCount").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const broadcastSchedules = mysqlTable("broadcast_schedules", {
  id: int("id").autoincrement().primaryKey(),
  subject: varchar("subject", { length: 500 }).notNull(),
  message: text("message").notNull(),
  lineMessage: text("lineMessage"),
  imageUrl: varchar("imageUrl", { length: 500 }),
  skipLine: tinyint("skipLine").notNull().default(0),
  skipEmail: tinyint("skipEmail").notNull().default(0),
  scheduledAt: datetime("scheduledAt").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const weeklyPropertyDigests = mysqlTable("weekly_property_digests", {
  weekStart: varchar("weekStart", { length: 10 }).primaryKey(),
  payload: json("payload").notNull(),
  propertyCount: int("propertyCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const weeklyPropertyDigestDeliveries = mysqlTable(
  "weekly_property_digest_deliveries",
  {
    weekStart: varchar("weekStart", { length: 10 }).notNull(),
    userId: int("userId").notNull(),
    status: varchar("status", { length: 20 }).default("sending").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    sentAt: timestamp("sentAt"),
  },
  table => [
    primaryKey({
      name: "pk_weekly_property_digest_delivery",
      columns: [
      table.weekStart,
      table.userId
      ],
    }),
    index("idx_weekly_property_digest_status").on(
      table.weekStart,
      table.status
    ),
  ]
);

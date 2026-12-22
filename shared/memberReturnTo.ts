/** Only explicitly supported member pages; never redirect to external URLs. */
export function safeMemberReturnTo(value: string | null | undefined) {
  return value && (/^\/v2\/property\/\d+$/.test(value) || /^\/v2\/property-search(?:\?requestId=[1-9]\d*)?$/.test(value)) ? value : "/v2/properties";
}

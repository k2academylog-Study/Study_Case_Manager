export function isAiWebhookPath(pathname) {
  return pathname === "/api/v1/webhooks/whatsapp" || pathname === "/api/v1/webhooks/email";
}

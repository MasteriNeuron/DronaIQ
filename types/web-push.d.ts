declare module "web-push" {
  export interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
  export interface VapidDetails { subject: string; publicKey: string; privateKey: string }
  export interface SendOptions { vapidDetails?: VapidDetails; TTL?: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string; timeout?: number }
  export class WebPushError extends Error { statusCode: number }
  export function sendNotification(subscription: PushSubscription, payload?: string, options?: SendOptions): Promise<unknown>;
  const webpush: { sendNotification: typeof sendNotification };
  export default webpush;
}

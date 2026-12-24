export interface AttachmentConversationPort {
  get(userId: string, conversationId: string): Promise<unknown>;
}

let configuredPort: AttachmentConversationPort | undefined;

export function configureAttachmentConversationPort(
  port: AttachmentConversationPort,
): void {
  configuredPort = port;
}

export function getAttachmentConversationPort(): AttachmentConversationPort {
  if (!configuredPort) {
    throw new Error(
      "AttachmentConversationPort has not been configured. Call wireModules() during application startup.",
    );
  }
  return configuredPort;
}

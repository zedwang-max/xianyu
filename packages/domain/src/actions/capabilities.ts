export const platformCapabilities = [
  "listing.read",
  "listing.write",
  "inventory.read",
  "inventory.write",
  "order.read",
  "order.fulfill",
  "refund.create",
  "conversation.read",
  "conversation.reply",
  "promotion.write",
] as const;

export type PlatformCapability = (typeof platformCapabilities)[number];

export const capabilityModes = [
  "DENIED",
  "READ_ONLY",
  "PROPOSE_ONLY",
  "WRITE_WITH_APPROVAL",
] as const;

export type CapabilityMode = (typeof capabilityModes)[number];

export type CapabilitySnapshot = Readonly<Record<PlatformCapability, CapabilityMode>>;

export function deniedCapabilitySnapshot(): CapabilitySnapshot {
  return Object.fromEntries(
    platformCapabilities.map((capability) => [capability, "DENIED"]),
  ) as CapabilitySnapshot;
}

export function isWriteCapability(capability: PlatformCapability): boolean {
  return (
    capability.endsWith(".write") ||
    capability.endsWith(".reply") ||
    capability.endsWith(".fulfill") ||
    capability.endsWith(".create")
  );
}

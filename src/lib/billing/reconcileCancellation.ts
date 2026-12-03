export async function reconcileSubscriptionCancellation(disable: () => Promise<void>, readStatus: () => Promise<unknown>): Promise<void> {
  try {
    await disable();
  } catch (error) {
    const status = await readStatus();
    if (status !== "non-renewing" && status !== "cancelled" && status !== "completed") throw error;
  }
}

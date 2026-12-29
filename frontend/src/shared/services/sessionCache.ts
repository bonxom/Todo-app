type CacheResetHandler = () => void | Promise<void>;

const userResetHandlers = new Set<CacheResetHandler>();

export const registerUserCacheReset = (
  handler: CacheResetHandler,
): (() => void) => {
  userResetHandlers.add(handler);
  return () => {
    userResetHandlers.delete(handler);
  };
};

export const resetUserCache = async (): Promise<void> => {
  await Promise.all([...userResetHandlers].map((handler) => handler()));
};

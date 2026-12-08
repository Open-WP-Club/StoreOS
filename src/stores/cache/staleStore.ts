import useStoreConfig from '../storeConfigStore';

/** True once another store has been selected. */
export const isStaleStore = (storeId: string): boolean => {
  const current = useStoreConfig.getState().currentStoreId;
  return !!current && current !== storeId;
};

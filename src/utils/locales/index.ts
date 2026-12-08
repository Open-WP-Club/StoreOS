import * as common from './common';
import * as orders from './orders';
import * as products from './products';
import * as status from './status';

export const en = { ...common.en, ...orders.en, ...products.en, ...status.en };
export const bg: Record<keyof typeof en, string> = {
  ...common.bg,
  ...orders.bg,
  ...products.bg,
  ...status.bg,
};

import * as analytics from './analytics';
import * as common from './common';
import * as orders from './orders';
import * as pos from './pos';
import * as products from './products';
import * as status from './status';

export const en = {
  ...analytics.en,
  ...common.en,
  ...orders.en,
  ...pos.en,
  ...products.en,
  ...status.en,
};
export const bg: Record<keyof typeof en, string> = {
  ...analytics.bg,
  ...common.bg,
  ...orders.bg,
  ...pos.bg,
  ...products.bg,
  ...status.bg,
};

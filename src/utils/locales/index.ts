import * as word from './word';
import * as analytics from './analytics';
import * as common from './common';
import * as manage from './manage';
import * as misc from './misc';
import * as orders from './orders';
import * as pos from './pos';
import * as products from './products';
import * as rest from './rest';
import * as settings from './settings';
import * as status from './status';

export const en = {
  ...analytics.en,
  ...common.en,
  ...manage.en,
  ...misc.en,
  ...orders.en,
  ...pos.en,
  ...products.en,
  ...rest.en,
  ...settings.en,
  ...status.en,
  ...word.en,
};
export const bg: Record<keyof typeof en, string> = {
  ...analytics.bg,
  ...common.bg,
  ...manage.bg,
  ...misc.bg,
  ...orders.bg,
  ...pos.bg,
  ...products.bg,
  ...rest.bg,
  ...settings.bg,
  ...status.bg,
  ...word.bg,
};

import * as common from './common';
import * as orders from './orders';
import * as status from './status';

export const en = { ...common.en, ...orders.en, ...status.en };
export const bg: Record<keyof typeof en, string> = { ...common.bg, ...orders.bg, ...status.bg };

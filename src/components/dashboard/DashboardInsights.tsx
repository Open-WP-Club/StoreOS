import React, { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Lightbulb, X } from 'lucide-react';
import useAppSettings from '../../stores/appSettingsStore';
import useStoreConfig from '../../stores/storeConfigStore';
import useSettings from '../../stores/settingsStore';
import { computeInsights, type InsightKind } from '../../utils/insights';
import { tx } from '../../utils/i18n';
import type { WooCommerceOrder, WooCommerceProduct } from '../../types';

const TITLES: Record<InsightKind, string> = {
  lowStock: 'analytics.insightLowStock',
  stagnant: 'analytics.insightStagnant',
  ordersAttention: 'analytics.insightOrdersAttention',
  incomplete: 'analytics.insightIncomplete',
  highRefunds: 'analytics.insightHighRefunds',
};
const SEVERITY = {
  high: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  medium: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  low: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
};

interface Props {
  products: WooCommerceProduct[];
  orders: WooCommerceOrder[];
}

const DashboardInsights = React.memo(function DashboardInsights({ products, orders }: Props) {
  const storeId = useStoreConfig((s) => s.currentStoreId) ?? '';
  const thresholds = useAppSettings((s) => s.insightThresholds);
  const dismissed = useAppSettings((s) => s.dismissedInsights) ?? {};
  const dismiss = useAppSettings((s) => s.dismissInsight);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const lowStockThreshold = useSettings((s) => s.lowStockThreshold);

  const insights = useMemo(
    () => computeInsights({ products, orders, lowStockThreshold, thresholds, now: Date.now() }),
    [products, orders, lowStockThreshold, thresholds]
  );
  const now = Date.now();
  const visible = insights.filter((i) => !((dismissed[`${storeId}:${i.kind}`] ?? 0) > now));
  if (visible.length === 0) return null;

  return (
    <section ref={sectionRef} aria-labelledby="insights-heading" className="mb-6">
      <div className="flex items-center gap-2 mb-1">
        <Lightbulb className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <h2
          id="insights-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold text-gray-900 dark:text-white outline-none"
        >
          {tx('analytics.insightsTitle')}
        </h2>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
        {tx('analytics.insightsSubtitle')}
      </p>
      {/* items-start: a card with only a note stays compact instead of matching its row neighbour */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {visible.map((ins) => {
          const title = tx(TITLES[ins.kind] as never);
          return (
            <article key={ins.kind} aria-label={title} className="card p-4 transition-colors">
              <div
                className={`flex items-start justify-between gap-2 ${ins.items.length > 0 ? 'mb-2' : 'mb-1'}`}
              >
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-gray-900 dark:text-white">{title}</h3>
                  {ins.count > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${SEVERITY[ins.severity]}`}
                    >
                      {ins.count}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-icon btn-secondary"
                  title={tx('analytics.insightDismiss')}
                  aria-label={tx('analytics.insightDismissLabel', title)}
                  onClick={() => {
                    dismiss(storeId, ins.kind);
                    // The button unmounts with its card; keep keyboard focus inside the section, or, when this
                    // was the last card (the section unmounts too), on the next heading on the page.
                    const next =
                      visible.length === 1
                        ? sectionRef.current?.nextElementSibling?.querySelector<HTMLElement>(
                            'h2, h3'
                          )
                        : headingRef.current;
                    if (next) {
                      next.tabIndex = -1;
                      next.focus();
                    }
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {ins.items.length > 0 && (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {ins.items.map((it) => (
                    <li key={it.id} className="py-1.5 text-sm flex justify-between gap-3">
                      <Link
                        to={it.route}
                        title={it.label}
                        className="text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate"
                      >
                        {it.label}
                      </Link>
                      <span className="text-gray-500 dark:text-gray-400 shrink-0">{it.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
              {ins.count > ins.items.length && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {tx('analytics.insightMore', ins.count - ins.items.length)}
                </p>
              )}
              {ins.note && (
                <p
                  className={`text-xs text-gray-500 dark:text-gray-400 ${ins.items.length > 0 ? 'mt-2' : ''}`}
                >
                  {ins.note}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
});

export default DashboardInsights;

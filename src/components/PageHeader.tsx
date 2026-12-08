import React, { ReactElement, ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Alias for subtitle */
  description?: string;
  actions?: ReactNode;
}

/**
 * PageHeader - Consistent page header with title, subtitle, and optional actions
 */
export default function PageHeader({
  title,
  subtitle,
  description,
  actions,
}: PageHeaderProps): ReactElement {
  const subText = subtitle ?? description;
  return (
    <div className="mb-6 flex flex-wrap justify-between items-start gap-3">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h2>
        {subText && <p className="text-gray-600 dark:text-gray-400 mt-1">{subText}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

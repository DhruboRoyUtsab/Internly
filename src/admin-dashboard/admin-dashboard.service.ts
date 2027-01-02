import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaymentStatus } from '../common/enums/payment-status.enum.js';

export interface MonthlySignUps {
  /** "2026-11" */
  month: string;
  count: number;
}

/** One series per currency, because amounts in different currencies cannot be added up. */
export interface CurrencyRevenue {
  currency: string;
  months: { month: string; amount: number }[];
}

// Months start at midnight in Bangladesh, not in the server's time zone.
const TIME_ZONE = 'Asia/Dhaka';

/** This month and the five before it, so months without any rows are still returned. */
const LAST_SIX_MONTHS = `
  SELECT generate_series(
    date_trunc('month', now() AT TIME ZONE '${TIME_ZONE}') - interval '5 months',
    date_trunc('month', now() AT TIME ZONE '${TIME_ZONE}'),
    interval '1 month'
  ) AS start`;

@Injectable()
export class AdminDashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async signUpsPerMonth(): Promise<MonthlySignUps[]> {
    return this.dataSource.query(`
      SELECT to_char(m.start, 'YYYY-MM') AS month, COUNT(u.id)::int AS count
      FROM (${LAST_SIX_MONTHS}) m
      LEFT JOIN users u
        ON date_trunc('month', u.created_at AT TIME ZONE '${TIME_ZONE}') = m.start
        AND u.deleted_at IS NULL
      GROUP BY m.start
      ORDER BY m.start`);
  }

  /** Payments received minus refunds, in the month of the payment. */
  async revenuePerMonth(): Promise<CurrencyRevenue[]> {
    const rows: { currency: string; month: string; amount: number }[] = await this.dataSource.query(
      `
      SELECT c.currency, to_char(m.start, 'YYYY-MM') AS month,
        COALESCE(SUM(p.amount - p.refunded_amount), 0)::float AS amount
      FROM (${LAST_SIX_MONTHS}) m
      CROSS JOIN (
        SELECT DISTINCT upper(currency) AS currency FROM payments WHERE status::text = ANY($1)
      ) c
      LEFT JOIN payments p
        ON date_trunc('month', p.created_at AT TIME ZONE '${TIME_ZONE}') = m.start
        AND p.status::text = ANY($1)
        AND upper(p.currency) = c.currency
      GROUP BY c.currency, m.start
      ORDER BY c.currency, m.start`,
      [[PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED]],
    );
    const series = new Map<string, CurrencyRevenue>();
    for (const { currency, month, amount } of rows) {
      const entry = series.get(currency) ?? { currency, months: [] };
      entry.months.push({ month, amount });
      series.set(currency, entry);
    }
    return [...series.values()];
  }
}

import { executeGatewayCall, getRazorpayClient } from './razorpay.client';

export interface CreateRefundParams {
  paymentId: string;
  amountMinor?: number; // Optional: if omitted, full refund
  notes?: Record<string, string>;
  speed?: 'normal' | 'optimum';
  receipt?: string;
}

export interface RazorpayRefundResult {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  payment_id: string;
  notes: Record<string, string>;
  receipt: string | null;
  acquirer_data?: Record<string, unknown>;
  created_at: number;
  batch_id: string | null;
  status: string; // 'pending' | 'processed' | 'failed'
  speed_processed: string;
  speed_requested: string;
}

/**
 * Creates razorpay refund.
 * @param params - Input parameter.
 */
export async function createRazorpayRefund(
  params: CreateRefundParams,
): Promise<RazorpayRefundResult> {
  return executeGatewayCall(
    async () => {
      const razorpay = getRazorpayClient();
      const payload: Record<string, unknown> = {
        notes: params.notes ?? {},
      };
      if (params.amountMinor !== undefined) {
        payload.amount = params.amountMinor;
      }
      if (params.speed) {
        payload.speed = params.speed;
      }
      if (params.receipt) {
        payload.receipt = params.receipt;
      }

      // razorpay.payments.refund signature accepts paymentId and options
      const refund = await (
        razorpay.payments as unknown as {
          refund: (paymentId: string, payload: Record<string, unknown>) => Promise<unknown>;
        }
      ).refund(params.paymentId, payload);

      return refund as unknown as RazorpayRefundResult;
    },
    { operationName: 'Create Razorpay refund' },
  );
}

/**
 * Fetches razorpay refund.
 * @param paymentId - Input parameter.
 * @param refundId - Input parameter.
 */
export async function fetchRazorpayRefund(
  paymentId: string,
  refundId: string,
): Promise<RazorpayRefundResult> {
  return executeGatewayCall(
    async () => {
      const razorpay = getRazorpayClient();
      const refundsApi = (
        razorpay as unknown as { refunds: { fetch: (id: string) => Promise<unknown> } }
      ).refunds;
      const refund = await refundsApi.fetch(refundId);
      return refund as unknown as RazorpayRefundResult;
    },
    { isGet: true, operationName: 'Fetch Razorpay refund' },
  );
}

import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "../../../../lib/supabase";
import { CREDIT_PACKS } from "../../../../lib/packs";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-paystack-signature");
    const secret = process.env.PAYSTACK_SECRET_KEY || "";

    const expected = crypto
      .createHmac("sha512", secret)
      .update(rawBody)
      .digest("hex");

    if (!signature || signature !== expected) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const event = JSON.parse(rawBody);
    if (event.event === "charge.success") {
      const tx = event.data;
      const meta = tx?.metadata || {};
      const pack = CREDIT_PACKS.find((p) => p.id === meta.pack_id);

      if (
        tx?.status === "success" &&
        pack &&
        meta.user_id &&
        tx.amount >= pack.priceKes * 100
      ) {
        const supabaseAdmin = getSupabaseAdmin();
        await supabaseAdmin.rpc("confirm_paystack_topup", {
          p_user_id: String(meta.user_id),
          p_reference: String(tx.reference),
          p_amount_kes: pack.priceKes,
          p_credits: pack.credits,
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return NextResponse.json({ error: "Webhook error" }, { status: 500 });
  }
}
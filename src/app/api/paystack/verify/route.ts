import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "../../../../lib/supabase";
import { CREDIT_PACKS } from "../../../../lib/packs";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: "Invalid session." }, { status: 401 });
    }

    const { reference } = await req.json();
    if (!reference) {
      return NextResponse.json({ error: "Missing payment reference." }, { status: 400 });
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        },
      }
    );

    const verifyData = await verifyRes.json();
    const tx = verifyData?.data;

    if (!verifyRes.ok || !verifyData.status || tx?.status !== "success") {
      return NextResponse.json(
        { error: "Payment was not completed." },
        { status: 400 }
      );
    }

    const meta = tx.metadata || {};
    const pack = CREDIT_PACKS.find((p) => p.id === meta.pack_id);

    if (!pack || meta.user_id !== user.id || tx.amount < pack.priceKes * 100) {
      return NextResponse.json(
        { error: "Payment metadata mismatch." },
        { status: 400 }
      );
    }

    const { data: credited } = await supabaseAdmin.rpc(
      "confirm_paystack_topup",
      {
        p_user_id: user.id,
        p_reference: String(reference),
        p_amount_kes: pack.priceKes,
        p_credits: pack.credits,
      }
    );

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("credits")
      .eq("id", user.id)
      .single();

    return NextResponse.json({
      credited: Boolean(credited),
      creditsAdded: credited ? pack.credits : 0,
      totalCredits: profile?.credits ?? 0,
    });
  } catch (err) {
    console.error("Paystack verify error:", err);
    return NextResponse.json(
      { error: "Failed to verify payment." },
      { status: 500 }
    );
  }
}
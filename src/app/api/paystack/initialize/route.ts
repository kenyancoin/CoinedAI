import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "../../../../lib/supabase";
import { CREDIT_PACKS } from "../../../../lib/packs";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "Please log in first." }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user || !user.email) {
      return NextResponse.json({ error: "Invalid user session." }, { status: 401 });
    }

    const body = await req.json();
    const pack = CREDIT_PACKS.find((p) => p.id === body?.packId);
    if (!pack) {
      return NextResponse.json({ error: "Invalid credit pack." }, { status: 400 });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

    const paystackRes = await fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: user.email,
          amount: pack.priceKes * 100, // Paystack uses lowest unit (cents)
          currency: "KES",
          callback_url: `${appUrl}/`,
          metadata: {
            user_id: user.id,
            pack_id: pack.id,
            credits: pack.credits,
          },
        }),
      }
    );

    const data = await paystackRes.json();
    if (!paystackRes.ok || !data.status) {
      return NextResponse.json(
        { error: data?.message || "Could not start Paystack checkout." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      authorizationUrl: data.data.authorization_url,
      reference: data.data.reference,
    });
  } catch (err) {
    console.error("Paystack init error:", err);
    return NextResponse.json(
      { error: "Failed to initialize payment." },
      { status: 500 }
    );
  }
}
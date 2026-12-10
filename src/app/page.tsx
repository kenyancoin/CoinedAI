"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "../lib/supabase";
import { CREDIT_PACKS } from "../lib/packs";
import VideoStudioPlayer, {
  RenderedScene,
} from "../components/VideoStudioPlayer";

const STYLES = [
  { id: "realistic", label: "Real People & Life" },
  { id: "anime", label: "Anime" },
  { id: "cartoon3d", label: "3D Cartoon" },
  { id: "comic2d", label: "2D Cartoon / Comic" },
  { id: "commercial", label: "Product / Commercial" },
  { id: "cinematic", label: "Dark Cinematic" },
];

const CATEGORIES = [
  { id: "general", label: "Any Topic" },
  { id: "people", label: "People & Lifestyle" },
  { id: "cars", label: "Cars & Automotive" },
  { id: "products", label: "Bottles & Products" },
  { id: "food", label: "Food & Fruits" },
  { id: "motivation", label: "Motivation" },
  { id: "facts", label: "Facts & Stories" },
];

const VOICES = [
  { id: "luna", label: "Luna (Female • Warm)" },
  { id: "thalia", label: "Thalia (Female • Crisp)" },
  { id: "athena", label: "Athena (Female • Pro)" },
  { id: "orion", label: "Orion (Male • Deep)" },
  { id: "apollo", label: "Apollo (Male • Confident)" },
  { id: "zeus", label: "Zeus (Male • Bold)" },
];

interface HistoryItem {
  id: string;
  topic: string;
  created_at: string;
}

export default function HomePage() {
  const supabase = getSupabaseBrowser();

  const [session, setSession] = useState<Session | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [credits, setCredits] = useState<number>(0);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // Auth form state
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");

  // Generator state
  const [topic, setTopic] = useState("");
  const [style, setStyle] = useState("realistic");
  const [category, setCategory] = useState("general");
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [voice, setVoice] = useState("luna");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const [result, setResult] = useState<{
    title: string;
    aspectRatio: string;
    scenes: RenderedScene[];
  } | null>(null);

  // Payment state
  const [showTopup, setShowTopup] = useState(false);
  const [payingPackId, setPayingPackId] = useState<string | null>(null);
  const [paymentMsg, setPaymentMsg] = useState("");
  const verifiedRef = useRef(false);

  const loadUserData = useCallback(
    async (userId: string) => {
      const [{ data: profile }, { data: videos }] = await Promise.all([
        supabase.from("profiles").select("credits").eq("id", userId).single(),
        supabase
          .from("videos")
          .select("id, topic, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(6),
      ]);

      if (profile) setCredits(profile.credits);
      if (videos) setHistory(videos);
    },
    [supabase]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) {
        loadUserData(data.session.user.id);
      }
      setLoadingAuth(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
      if (sess) {
        loadUserData(sess.user.id);
      } else {
        setCredits(0);
        setHistory([]);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [supabase, loadUserData]);

  // Verify Paystack redirect (?reference=... or ?trxref=...)
  useEffect(() => {
    if (!session || verifiedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (!reference) return;

    verifiedRef.current = true;
    fetch("/api/paystack/verify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ reference }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (typeof data.totalCredits === "number") {
          setCredits(data.totalCredits);
          setPaymentMsg(
            data.credited
              ? `Payment confirmed! +${data.creditsAdded} credits added.`
              : "Payment already verified."
          );
        }
        window.history.replaceState({}, "", "/");
      })
      .catch(() => {
        setPaymentMsg("Could not verify payment automatically.");
      });
  }, [session]);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg("");

    if (isSignUp) {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        setAuthMsg(error.message);
      } else if (!data.session) {
        setAuthMsg(
          "Account created! Check your email to confirm (or disable 'Confirm email' in Supabase Auth settings for instant login)."
        );
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) setAuthMsg(error.message);
    }
  }

  async function handleBuyPack(packId: string) {
    if (!session) return;
    setPayingPackId(packId);
    setPaymentMsg("");

    try {
      const res = await fetch("/api/paystack/initialize", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ packId }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed.");
      window.location.href = data.authorizationUrl;
    } catch (err) {
      setPaymentMsg(err instanceof Error ? err.message : "Payment error.");
      setPayingPackId(null);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;

    if (credits < 1) {
      setShowTopup(true);
      setGenError("You need at least 1 credit. Pick a credit pack below!");
      return;
    }

    setGenerating(true);
    setGenError("");

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          topic,
          style,
          category,
          aspectRatio,
          voice,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 402) setShowTopup(true);
        throw new Error(data.error || "Generation failed.");
      }

      setResult(data);
      await loadUserData(session.user.id);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setGenerating(false);
    }
  }

  if (loadingAuth) {
    return (
      <main className="min-h-screen bg-zinc-950 text-white flex items-center justify-center">
        <p className="text-zinc-400">Loading coined-ai...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 space-y-6">
          <div className="text-center space-y-2">
            <span className="inline-block rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-400">
              PAY-AS-YOU-GO AI VIDEO STUDIO
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight">
              coined-ai
            </h1>
            <p className="text-sm text-zinc-400">
              Generate Anime, Cartoon, Product Ads & Realistic AI Videos in
              seconds. Pay only for what you create via M-Pesa or Card.
            </p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            <input
              type="email"
              required
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm outline-none focus:border-emerald-400"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm outline-none focus:border-emerald-400"
            />
            {authMsg && (
              <p className="rounded-lg bg-amber-500/15 border border-amber-500/30 p-3 text-xs text-amber-200">
                {authMsg}
              </p>
            )}
            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 py-3 font-bold text-zinc-950 transition cursor-pointer"
            >
              {isSignUp ? "Create Account" : "Sign In"}
            </button>
          </form>

          <button
            onClick={() => {
              setIsSignUp(!isSignUp);
              setAuthMsg("");
            }}
            className="w-full text-center text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            {isSignUp
              ? "Already have an account? Sign In"
              : "New here? Create an account"}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white">
      {/* Navbar */}
      <header className="border-b border-zinc-800 bg-zinc-950/90 sticky top-0 z-20 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <span className="text-xl font-extrabold tracking-tight">
              coined-ai
            </span>
            <span className="hidden sm:inline text-xs text-zinc-500">
              {session.user.email}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-sm font-bold text-emerald-300">
              {credits} {credits === 1 ? "Credit" : "Credits"}
            </div>
            <button
              onClick={() => setShowTopup(!showTopup)}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-sm font-bold text-zinc-950 transition cursor-pointer"
            >
              Buy Credits
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="rounded-xl border border-zinc-700 hover:bg-zinc-800 px-3 py-2 text-xs text-zinc-300 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 space-y-8">
        {paymentMsg && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200">
            {paymentMsg}
          </div>
        )}

        {/* Credit Packs Drawer */}
        {showTopup && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">
                  Top Up Credits (M-Pesa & Card via Paystack)
                </h2>
                <p className="text-xs text-zinc-400">
                  1 credit = 1 full HD AI video. Credits never expire.
                </p>
              </div>
              <button
                onClick={() => setShowTopup(false)}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              {CREDIT_PACKS.map((pack) => (
                <div
                  key={pack.id}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 p-5 flex flex-col justify-between space-y-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{pack.name}</span>
                      {pack.badge && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                          {pack.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-emerald-400">
                      KES {pack.priceKes.toLocaleString()}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {pack.credits} Video Credits (KES{" "}
                      {Math.round(pack.priceKes / pack.credits)}/video)
                    </p>
                  </div>

                  <button
                    onClick={() => handleBuyPack(pack.id)}
                    disabled={payingPackId === pack.id}
                    className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 py-2.5 text-sm font-bold text-zinc-950 transition cursor-pointer"
                  >
                    {payingPackId === pack.id ? "Redirecting..." : "Pay Now"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Main Studio Grid */}
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Prompt & Style Controls */}
          <form
            onSubmit={handleGenerate}
            className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 space-y-5 h-fit"
          >
            <div>
              <h2 className="text-xl font-bold">Create AI Video</h2>
              <p className="text-xs text-zinc-400">
                Choose your visual style, niche, and topic (uses 1 credit).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-2">
                Video Topic / Prompt
              </label>
              <textarea
                rows={3}
                required
                placeholder="e.g. A luxury matte black soda bottle splashing through ice in slow motion..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-2">
                Visual Style
              </label>
              <div className="grid grid-cols-2 gap-2">
                {STYLES.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    onClick={() => setStyle(s.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold text-left transition cursor-pointer ${
                      style === s.id
                        ? "border-emerald-400 bg-emerald-500/15 text-emerald-300"
                        : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs outline-none focus:border-emerald-400"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Aspect Ratio
                </label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs outline-none focus:border-emerald-400"
                >
                  <option value="9:16">9:16 (TikTok / Reels)</option>
                  <option value="16:9">16:9 (YouTube)</option>
                  <option value="1:1">1:1 (Square Ad)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                AI Voiceover
              </label>
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs outline-none focus:border-emerald-400"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            {genError && (
              <p className="rounded-lg bg-red-500/15 border border-red-500/30 p-3 text-xs text-red-300">
                {genError}
              </p>
            )}

            <button
              type="submit"
              disabled={generating}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 py-3.5 font-extrabold text-zinc-950 transition cursor-pointer"
            >
              {generating
                ? "Generating Script, Voice & Visuals..."
                : "Generate Video (1 Credit)"}
            </button>
          </form>

          {/* Right: Video Preview & Recent History */}
          <div className="lg:col-span-7 space-y-6">
            {result ? (
              <VideoStudioPlayer
                title={result.title}
                aspectRatio={result.aspectRatio}
                scenes={result.scenes}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-12 text-center space-y-2">
                <p className="text-base font-semibold text-zinc-300">
                  Your generated video will appear here
                </p>
                <p className="text-xs text-zinc-500">
                  Pick a style (Anime, Cartoon, Real People, Products, Cars,
                  Fruits), enter your topic, and click Generate.
                </p>
              </div>
            )}

            {history.length > 0 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
                <h3 className="text-sm font-bold text-zinc-300">
                  Recent Generations
                </h3>
                <ul className="space-y-2">
                  {history.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-2 text-xs"
                    >
                      <span className="truncate text-zinc-300">{item.topic}</span>
                      <span className="ml-3 shrink-0 text-zinc-500">
                        {new Date(item.created_at).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
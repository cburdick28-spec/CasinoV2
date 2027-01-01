"use client";

import Link from "next/link";
import { useUser } from "@/lib/UserContext";
import AuthForm from "@/components/AuthForm";
import { LISTED_GAMES } from "@/lib/gameList";
import Money from "@/components/Money";
import { markFloorFullscreen } from "@/lib/floorFullscreen";

export default function Home() {
  const { user, jackpot, loading } = useUser();

  if (loading) return <div className="text-center py-20 text-muted">Loading the casino floor...</div>;
  if (!user) return <AuthForm />;

  return (
    <div className="flex flex-col gap-8">
      <div
        className="panel p-6 flex flex-col md:flex-row md:items-center gap-4"
        style={{ borderColor: user.vip.color }}
      >
        <div>
          <div className="text-sm text-muted">Welcome back</div>
          <div className="text-2xl font-extrabold">{user.username}</div>
          <div className="mt-1 flex items-center gap-2 text-sm" style={{ color: user.vip.color }}>
            <span>{user.vip.emoji}</span>
            <span className="font-semibold">{user.vip.name} VIP</span>
            {user.nextVip && (
              <span className="text-muted">
                &middot; ${(user.nextVip.min - user.money).toLocaleString()} to {user.nextVip.name}
              </span>
            )}
          </div>
        </div>
        <div className="md:ml-auto flex gap-6">
          <div>
            <div className="text-xs text-muted">Balance</div>
            <Money value={user.money} className="text-2xl font-extrabold text-[var(--gold)]" />
          </div>
          <div>
            <div className="text-xs text-muted">Progressive Jackpot</div>
            <Money value={jackpot} className="text-2xl font-extrabold text-[var(--gold)] glow inline-block px-2 rounded" />
          </div>
        </div>
      </div>

      {user.money <= 0 && (
        <div className="panel p-4 border-danger text-danger text-sm">
          You&apos;re out of money! Claim your daily reward from the navbar to keep playing.
        </div>
      )}

      <Link
        href="/floor"
        onClick={markFloorFullscreen}
        className="panel p-5 flex items-center gap-4 hover:border-[var(--gold)] transition-colors"
      >
        <div className="text-4xl">{"\u{1F3DB}\u{FE0F}"}</div>
        <div>
          <div className="font-bold text-lg flex items-center gap-2">
            Walk the 3D Casino Floor
            <span className="text-[10px] font-bold bg-[var(--accent)] text-white px-2 py-0.5 rounded-full">New</span>
          </div>
          <div className="text-sm text-muted">A real-time Three.js floor map — orbit around and click a podium to jump into any game.</div>
        </div>
      </Link>

      <div>
        <h2 className="text-lg font-bold mb-3">Pick a game</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {LISTED_GAMES.map((g) => (
            <Link
              key={g.slug}
              href={`/games/${g.slug}`}
              className="panel p-5 flex flex-col gap-2 hover:border-[var(--gold)] transition-colors relative"
            >
              {g.tag && (
                <span className="absolute top-3 right-3 text-[10px] font-bold bg-[var(--accent)] text-white px-2 py-0.5 rounded-full">
                  {g.tag}
                </span>
              )}
              <div className="text-3xl">{g.emoji}</div>
              <div className="font-bold text-lg">{g.name}</div>
              <div className="text-sm text-muted">{g.desc}</div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

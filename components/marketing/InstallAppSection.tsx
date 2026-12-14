"use client";

import * as React from "react";
import { BellRing, CheckCircle2, Download, Feather, Trophy, Zap } from "lucide-react";
import { NCMark } from "@/components/layout/NCLogo";
import { InstallHelpDialog, useInstallApp } from "@/components/pwa/InstallApp";

const PERKS = [
  { icon: BellRing, title: "Test & homework alerts", body: "Get notified the moment a test is scheduled or goes live." },
  { icon: Zap, title: "Opens in one tap", body: "Full-screen from your home screen — no browser, no typing links." },
  { icon: Feather, title: "Light & free", body: "No Play Store download. Takes almost no space on your phone." },
];

/**
 * "Get the app" band on the marketing page (F11): perks + the install button, with a
 * phone mock-up on wider screens. The button fires the browser's native install
 * prompt when available, else opens the per-platform steps. Hidden when already
 * running as the installed app. Light-only colours, like the rest of the page.
 */
export function InstallAppSection() {
  const { ready, installed, canInstall, platform, install } = useInstallApp();
  const [help, setHelp] = React.useState(false);
  const closeHelp = React.useCallback(() => setHelp(false), []);
  if (ready && installed) return null;

  const onClick = async () => {
    if ((await install()) === "manual") setHelp(true);
  };
  const label = platform === "ios" ? "Add to Home Screen" : canInstall ? "Install the app" : "Get the app";

  return (
    <section id="app" className="scroll-mt-20 px-4 pb-20 sm:px-6">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-gradient-to-br from-blue-50 via-white to-indigo-50 ring-1 ring-blue-100">
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-blue-200/40 blur-3xl" />
        <div className="relative grid items-center gap-10 px-6 py-12 sm:px-12 lg:grid-cols-[1.2fr_1fr] lg:py-14">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">Student app</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Your tests, homework &amp; ranks — on your phone
            </h2>
            <p className="mt-3 max-w-xl text-slate-600">
              Install the{" "}
              <span className="font-semibold text-slate-800">Neeraj Competitive Classes</span> app to take tests,
              finish homework and check the leaderboard in one tap.
            </p>

            <ul className="mt-7 grid gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {PERKS.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm ring-1 ring-blue-100">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-bold text-slate-900">{title}</span>
                    <span className="mt-0.5 block text-sm text-slate-600">{body}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={onClick}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700 sm:w-auto"
              >
                <Download className="h-4 w-4" /> {label}
              </button>
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Free · Android, iPhone &amp; computer
              </p>
            </div>
          </div>

          {/* Phone mock-up (decorative) */}
          <div className="relative mx-auto hidden w-60 lg:block" aria-hidden>
            <div className="rounded-[2.5rem] bg-slate-900 p-2.5 shadow-2xl shadow-blue-900/30">
              <div className="relative h-[26rem] overflow-hidden rounded-[2rem] bg-gradient-to-b from-blue-600 to-indigo-700">
                <div className="mx-auto mt-2 h-5 w-24 rounded-full bg-slate-900" />
                <div className="mt-10 flex flex-col items-center text-white">
                  <span className="rounded-3xl bg-white p-3 shadow-xl">
                    <NCMark className="h-14 w-14" />
                  </span>
                  <span className="mt-3 text-sm font-bold">Neeraj Classes</span>
                </div>
                <div className="absolute inset-x-3 top-56 rounded-2xl bg-white/95 p-3 shadow-lg">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900">
                    <BellRing className="h-3.5 w-3.5 text-blue-600" /> New test scheduled
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">SSC GD Mock 12 · Today, 6:00 PM</p>
                </div>
                <div className="absolute inset-x-3 top-[19.5rem] rounded-2xl bg-white/95 p-3 shadow-lg">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900">
                    <Trophy className="h-3.5 w-3.5 text-amber-500" /> You moved up to #4
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Weekly leaderboard</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <InstallHelpDialog open={help} onClose={closeHelp} platform={platform} />
    </section>
  );
}

import { redirect } from "next/navigation";

// The legacy single-page AI quiz builder is retired: it saved quizzes straight from
// the browser to the database, which no longer exists as a browser-reachable path
// (D38). Its replacement is the test wizard at /admin/quizzes/new, which saves
// through the server-enforced POST /api/tests. Unauthed visitors are bounced to
// /login there by the proxy.
export default function LegacyHomePage() {
  redirect("/admin/quizzes/new");
}

import { NextResponse } from "next/server";
import { col, withId } from "@/utils/db";

/**
 * Public, no-auth list of active batches for the student signup dropdown.
 * Exposes ONLY public-safe fields (id, name, start_time, end_time) — never `secret_pass`.
 */
export async function GET() {
  try {
    const data = await (await col("batches"))
      .find({ status: "active" }, { projection: { name: 1, start_time: 1, end_time: 1 } })
      .sort({ created_at: -1 })
      .toArray();

    return NextResponse.json(data.map(withId));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

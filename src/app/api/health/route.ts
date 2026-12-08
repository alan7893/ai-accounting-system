import { NextResponse } from "next/server";
import { isAuthConfigured } from "@/lib/auth";
import { getExtractionStatus } from "@/lib/extract";

export async function GET() {
  return NextResponse.json({
    ok: true,
    authConfigured: isAuthConfigured(),
    extraction: getExtractionStatus(),
  });
}

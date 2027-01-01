import { NextResponse } from "next/server";
import { dataErrorMessage } from "@/lib/clientData/errors";

export function dataError(status: 400 | 401 | 409 | 500) {
  return NextResponse.json({ error: dataErrorMessage(status) }, { status });
}

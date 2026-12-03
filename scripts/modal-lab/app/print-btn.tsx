"use client";
import { printInPlace } from "@/lib/print-in-place";
export function PrintBtn() { return <button type="button" id="print" onClick={() => printInPlace("/print-page")}>F9 인쇄</button>; }

"use client";
import { useRouter } from "next/navigation";
export default function SaveBtn() { const r = useRouter(); return <button id="save" type="button" onClick={() => r.replace("/item/1")}>저장</button>; }

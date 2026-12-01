import { dateShortLabel, groupShareByParty, sumQtyLabel, type ItemRole, type ShareEntry, type ShareGroup, type ShareLine } from "@/lib/share-model";

// 공유 이미지의 "묶음" 모양 — 거래처 한 번 → 품명·규격·LOT 묶음 머리 → 날짜 줄들(시안 승인).
//  · 묶음 안 줄이 2개 이상이면 머리 한 줄(품명·규격·LOT, 오른쪽 소계) + 날짜 줄들, 1개뿐이면 한 줄 그대로.
//  · 반품 줄은 빨간 글씨 + 빨간 딱지. 전표번호는 날짜 옆 작은 회색 글씨, 비고는 노란 칸.
//  · 장이 넘치면 묶음 단위로 나누고, 새 장 맨 위에 거래처 띠를 다시 그린다.
export type Ctx = CanvasRenderingContext2D;
export type GroupBlock = { h: number; band: string | null; isEntry: boolean; draw: (ctx: Ctx, y: number) => void };
export type GroupPage = { blocks: GroupBlock[]; h: number };
/** 그리는 쪽(share-render.ts)이 가진 크기·글꼴·색을 넘겨받는다 — 같은 값을 두 곳에 두지 않으려고. */
export type GroupEnv = {
  W: number;
  PAD: number;
  budget: number;
  family: string;
  primary: string;
  text: string;
  red: string;
  font: (family: string, weight: number, size: number) => string;
  fit: (ctx: Ctx, text: string, max: number) => string;
  pill: (ctx: Ctx, right: number, cy: number) => void;
};

/** 거래처 머리 띠 바탕 — 제목줄(파랑)과 맞붙어 겹쳐 보이지 않게 파랑 막대 없이 옅은 회색 하나로 그린다. 묶음 그림과 거래처별 그림이 같이 쓴다. */
export function drawPartyBandBg(ctx: Ctx, W: number, y: number, h: number) {
  ctx.fillStyle = "#eef0f4";
  ctx.fillRect(0, y, W, h);
}

const PARTY_H = 28;
const GROUP_H = 24;
const LINE_H = 22;
const SUB_H = 18;
const GAP = 8;

type Row = { date: string; spec: string; doc: string; main: string; left2: string; remark: string; isReturn: boolean };

function rowOf(line: ShareLine, roles: readonly ItemRole[], showSpec = false): Row {
  const has = (r: ItemRole) => roles.includes(r);
  const { entry, it } = line;
  const amount = has("amount") ? it.amount : "";
  const qty = has("qty") ? it.qty : "";
  const price = has("price") && it.price ? (qty || amount ? `× ${it.price}` : it.price) : "";
  const tax = has("tax") && it.tax ? `세액 ${it.tax}` : "";
  return {
    date: dateShortLabel(entry.date),
    spec: showSpec && has("spec") && it.spec && it.spec !== "-" ? it.spec : "", // 묶음 안에서 규격이 서로 다를 때만 줄마다 규격을 적는다
    doc: [entry.docNo ? `전표 ${entry.docNo}` : "", ...entry.extras].filter(Boolean).join(" · "),
    main: amount || qty,
    left2: [amount ? qty : "", price, tax].filter(Boolean).join("  "),
    remark: has("remark") ? it.remark : "",
    isReturn: !!entry.isReturn,
  };
}

export function buildGroupedPages(entries: ShareEntry[], roles: readonly ItemRole[], env: GroupEnv): GroupPage[] {
  const { W, PAD, family, text, red, font, fit, pill } = env;
  const innerW = W - PAD * 2;
  const has = (r: ItemRole) => roles.includes(r);

  const lineH = (r: Row) => LINE_H + (r.left2 || r.remark ? SUB_H : 0);

  // 줄 하나를 y에서 그리고 다 쓴 높이를 돌려준다. indent는 왼쪽 들여쓰기.
  const drawLine = (ctx: Ctx, r: Row, y: number, indent: number) => {
    const col = r.isReturn ? red : text;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillStyle = col;
    ctx.font = font(family, 700, 13.5);
    const mainW = r.main ? ctx.measureText(r.main).width : 0;
    if (r.main) ctx.fillText(r.main, W - PAD, y + 11);
    ctx.textAlign = "left";
    let x = PAD + indent;
    if (r.isReturn) {
      // 딱지는 왼쪽 끝에서 오른쪽으로 그린다(pill은 오른쪽 끝 기준이라 폭을 재서 맞춘다).
      ctx.font = "700 11px sans-serif";
      const pw = ctx.measureText("반품").width + 12;
      pill(ctx, x + pw, y + 11);
      x += pw + 6;
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = col;
    ctx.font = font(family, 700, 13.5);
    const dateW = ctx.measureText(r.date).width;
    ctx.fillText(r.date, x, y + 11);
    let nx = x + dateW + 8;
    if (r.spec) {
      ctx.fillStyle = r.isReturn ? red : "#344054";
      ctx.font = font(family, 600, 12.5);
      const specShown = fit(ctx, r.spec, Math.max(40, (W - PAD - mainW - 12 - nx) * 0.7));
      ctx.fillText(specShown, nx, y + 11);
      nx += ctx.measureText(specShown).width + 8;
    }
    if (r.doc) {
      ctx.fillStyle = "#98a2b3";
      ctx.font = font(family, 400, 11.5);
      ctx.fillText(fit(ctx, r.doc, Math.max(30, W - PAD - mainW - 12 - nx)), nx, y + 11);
    }
    if (r.left2 || r.remark) {
      const sub = y + LINE_H;
      ctx.fillStyle = r.isReturn ? red : "#556";
      ctx.font = font(family, r.isReturn ? 700 : 400, 12.5);
      const remarkW = r.remark ? Math.min(ctx.measureText(r.remark).width + 14, innerW * 0.4) : 0;
      ctx.textAlign = "left";
      ctx.fillText(fit(ctx, r.left2, innerW - indent - remarkW - 8), PAD + indent, sub + 8);
      if (r.remark) {
        ctx.fillStyle = "#fff2cc";
        ctx.beginPath();
        ctx.roundRect(W - PAD - remarkW, sub, remarkW, 17, 6);
        ctx.fill();
        ctx.fillStyle = "#8a5a00";
        ctx.textAlign = "center";
        ctx.fillText(fit(ctx, r.remark, remarkW - 10), W - PAD - remarkW / 2, sub + 8.5);
      }
    }
  };

  const nameSpec = (g: ShareGroup) => [has("spec") ? g.spec : "", has("lot") && g.lot && g.lot !== "-" ? `LOT ${g.lot}` : ""].filter((v) => v && v !== "-").join(" · ");

  // 묶음 한 덩어리(머리 + 날짜 줄들)
  const groupBlock = (g: ShareGroup, lines: ShareLine[], partyLabel: string | null): GroupBlock => {
    const rows = lines.map((l) => rowOf(l, roles, !g.spec));
    const single = rows.length === 1;
    const sub = nameSpec(g);
    const subtotal = has("qty") && !single ? sumQtyLabel(lines.map((l) => l.it.qty)) : "";
    const partyH = partyLabel !== null ? PARTY_H : 0;
    const bodyH = rows.reduce((s, r) => s + lineH(r), 0);
    const h = partyH + GROUP_H + bodyH + GAP / 2;
    return {
      h,
      band: null,
      isEntry: true,
      draw: (ctx, y) => {
        let cy = y;
        if (partyLabel !== null) {
          drawPartyBandBg(ctx, W, cy, PARTY_H);
          ctx.textBaseline = "middle";
          ctx.textAlign = "left";
          ctx.fillStyle = text;
          ctx.font = font(family, 700, 15);
          ctx.fillText(fit(ctx, partyLabel || "-", innerW - 4), PAD + 2, cy + PARTY_H / 2);
          cy += PARTY_H;
        }
        // 묶음 머리: 품명 + 규격·LOT, 오른쪽 소계
        ctx.strokeStyle = "#e3e7ee";
        ctx.beginPath();
        ctx.moveTo(PAD, cy + 0.5);
        ctx.lineTo(W - PAD, cy + 0.5);
        ctx.stroke();
        ctx.textBaseline = "middle";
        ctx.textAlign = "right";
        let subW = 0;
        if (subtotal) {
          ctx.fillStyle = "#667085";
          ctx.font = font(family, 400, 12.5);
          const t = `소계 ${subtotal}`;
          subW = ctx.measureText(t).width + 10;
          ctx.fillText(t, W - PAD, cy + GROUP_H / 2 + 1);
        }
        ctx.textAlign = "left";
        ctx.fillStyle = text;
        ctx.font = font(family, 700, 14);
        const nameShown = fit(ctx, g.name || "-", Math.max(60, innerW - 8 - subW));
        ctx.fillText(nameShown, PAD + 8, cy + GROUP_H / 2 + 1);
        if (sub) {
          const nx = PAD + 8 + ctx.measureText(nameShown).width + 8;
          ctx.fillStyle = "#667085";
          ctx.font = font(family, 400, 12.5);
          ctx.fillText(fit(ctx, sub, Math.max(20, W - PAD - nx - subW)), nx, cy + GROUP_H / 2 + 1);
        }
        cy += GROUP_H;
        for (const r of rows) {
          drawLine(ctx, r, cy, 20);
          cy += lineH(r);
        }
        ctx.fillStyle = "#eceff4";
        ctx.fillRect(0, y + h - GAP / 2, W, GAP / 2);
      },
    };
  };

  // 한 묶음이 한 장보다 길면(줄이 아주 많을 때) 줄을 나눠 머리를 다시 그린다.
  const maxBodyH = env.budget - PARTY_H - GROUP_H - 20;
  const pieces = (g: ShareGroup): ShareLine[][] => {
    const out: ShareLine[][] = [];
    let cur: ShareLine[] = [];
    let curH = 0;
    for (const l of g.lines) {
      const hh = lineH(rowOf(l, roles, !g.spec));
      if (cur.length && curH + hh > maxBodyH) {
        out.push(cur);
        cur = [];
        curH = 0;
      }
      cur.push(l);
      curH += hh;
    }
    if (cur.length) out.push(cur);
    return out;
  };

  const pages: GroupPage[] = [];
  let cur: GroupPage = { blocks: [], h: 0 };
  for (const p of groupShareByParty(entries, roles)) {
    let firstOfParty = true;
    for (const g of p.groups) {
      for (const lines of pieces(g)) {
        // 새 장이 시작되면 거래처 띠를 다시 그린다(어느 거래처인지 알 수 있게).
        let b = groupBlock(g, lines, firstOfParty || cur.blocks.length === 0 ? p.party : null);
        if (cur.h + b.h > env.budget && cur.blocks.length) {
          pages.push(cur);
          cur = { blocks: [], h: 0 };
          b = groupBlock(g, lines, p.party);
        }
        cur.blocks.push(b);
        cur.h += b.h;
        firstOfParty = false;
      }
    }
  }
  pages.push(cur);
  return pages;
}

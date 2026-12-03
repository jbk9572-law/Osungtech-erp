import Link from "next/link";
import { PrintBtn } from "../../print-btn";
export default function Item() { return <div id="item-body"><p>ITEM</p><input id="txt" defaultValue="" /><input id="search" type="search" /><PrintBtn /><Link id="to-new" href="/new">새로(모달→모달)</Link>
<form id="f" method="get" action="/item/1"><input name="q" defaultValue="" /><button id="sub">조회</button></form></div>; }

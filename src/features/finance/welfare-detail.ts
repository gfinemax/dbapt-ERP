// A receipt or a specific purpose takes precedence over a merchant name.
// Keep the bank draft rules in finance.welfare_detail_code in sync.
const products = [
  ["DRINK", /커피|음료|생수|아메리카노|카페라[떼테]|녹차|홍차|탄산수|주스|에스프레소/],
  ["SNACK", /간식|다과|과자|과일|쿠키|케이크|식빵|빵구입|빵구매|^빵$/],
  ["MEAL", /식대|식사|식비|도시락|점심|중식비|석식비/],
] as const;
const shops = [
  ["DRINK", /스타벅스|starbucks|메가mgc커|메가엠지씨커피|컴포즈커피|투썸플레이스|빽다방|이디야|커피빈|coffee/],
  ["SNACK", /파리바게뜨|파리바게트|뚜레쥬르|뚜레주르|베이커리|빵집|제과점/],
  ["MEAL", /식당|해장국|국밥|설렁탕|갈비|국수|김밥|찌개|한솥/],
] as const;

export function welfareDetail(text: string, merchant = "") {
  const clean = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s/g, "")
    .replace(/복리후생비\(식대\)|식대·간식비/g, "");
  const vendor = clean(merchant);
  const primary = vendor.length >= 3 ? clean(text).replaceAll(vendor, "") : clean(text);
  const all = primary + " " + vendor;
  if (/업무추진|접대|상품권|기프티콘|선불|충전|커피머신|커피기계|커피포트|커피필터|음료수납|렌탈|수리|비품|임대|환불|취소/.test(all)) return null;
  if (/회식|건강검진|건강진단|경조사|축의금|조의금|피복비|근무복|유니폼/.test(all)) return null;
  const explicit = products.filter(([, pattern]) => pattern.test(primary));
  const matches = explicit.length ? explicit : [...products, ...shops].filter(([, pattern]) => pattern.test(all));
  const [first] = matches;
  if (!first || matches.some(([kind]) => kind !== first[0])) return null;
  const meeting = /회의|이사회|총회|운영회|대의원/.test(all);
  return { code: meeting ? "MEETING-OTHER" : "WELFARE-" + first[0],
    keyword: first[1].exec(all)![0], meeting, explicit: explicit.length > 0 };
}

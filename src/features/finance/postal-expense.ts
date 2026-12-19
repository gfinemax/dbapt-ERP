export const postageMerchant = "우정사업본부(우체국)";

export function isPostageMerchant(value?: string) {
  return value?.normalize("NFKC").replace(/\s/g, "") === postageMerchant;
}

// Other post office names may refer to banking, insurance or mobile services.
export function postalExpenseKeyword(description: string, merchant = "") {
  const compact = (text: string) => text.normalize("NFKC").replace(/\s/g, "");
  const primary = compact(description).replace(/전자우편|우편번호/g, "");
  const service = primary.match(/일반우편|등기우편|우편(?:물|발송|요금|료|비|배달|접수)|우표(?:구매|구입|대금)|준등기|빠른등기|익일특급|등기(?:발송|발신|소포)|내용증명(?:우편|발송|송달)|국제특급우편/);
  if (service) return service[0];
  const text = primary + compact(merchant);
  if (/보험|예금|적금|송금|금융|이체|알뜰폰|전화요금|인터넷요금|법무|소유권|등기부|부동산|수수료|쇼핑/.test(text)) return;
  return primary.match(/우편$|우편송부|우편으로발송|우편대금|우편반송|우편취급|우편수발|보통등기|일반등기|^우표$|^내용증명$/)?.[0] ?? text.match(/우체국|우정사업본부/)?.[0];
}

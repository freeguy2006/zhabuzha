// 網友回報查詢連結：由使用者自己點開第三方網站查看，本站不代查、不擷取內容
export function phoneLookupUrl(digits: string): string | null {
  if (!/^0\d{8,9}$/.test(digits)) return null; // 只支援國內號碼
  return `https://taiwancall.com/search.php?q=${digits}`;
}

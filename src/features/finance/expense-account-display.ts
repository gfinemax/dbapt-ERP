export function accountDisplay(parent: string, detail?: string) {
  const name = parent.split(">").pop()?.trim() || parent;
  if (!detail || name === detail || name.endsWith(")")) return name;
  const suffix = name === "복리후생비"
    ? detail.replace(/^식대·간식비$/, "식대").replace(/^기타 복리후생비$/, "기타").replace(/^(회식|경조사|건강검진|피복)비$/, "$1")
    : detail;
  return name + "(" + suffix + ")";
}

import { describe, expect, it } from "vitest";
import { accountDisplay, calculateTax, changeTaxMode, paymentLabel, splitGross, taxValid, vatReady } from "./expense-tax";
import { compareReceipts, vatDocument, vatIssue } from "./vat-review-model";
import { extractEvidenceText, type ExpenseEvidenceAttachment } from "./expense-evidence";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

const base = { id:"t", quantity:"1", unitPrice:"20120", supplyAmount:20120, vatAmount:0, totalAmount:20120,
  memo:"", itemName:"식대", taxCategory:"NO_VAT" as const };
const file = {ocrData: {totalAmount:20120,vatAmount:1829,supplyAmount:18291}} as ExpenseEvidenceAttachment;
const doc = expenseResolutionFixture({totalPaymentAmount:20120, supplyAmount:20120, vat:0, resolutionType:"SINGLE",
  expenseKind:"BANK_POST_APPROVAL", singleItems:[base], evidenceFiles:[], paymentMethod:"카드결제", reason:"현금카드 사용 · 조합통장 즉시출금"});

describe("receipt-based VAT",()=>{
  it("preserves gross, resets eligibility and handles manually rounded VAT",()=>{
    const included = calculateTax(changeTaxMode(base,"INCLUDED"),20120,true);
    expect(included).toMatchObject({supplyAmount:18291,vatAmount:1829,totalAmount:20120,taxCategory:"PENDING"});
    const manual = calculateTax({...changeTaxMode(included,"MANUAL"),vatAmount:1800},20120,false);
    expect(manual).toMatchObject({supplyAmount:18320,vatAmount:1800,totalAmount:20120});
    expect(calculateTax(changeTaxMode(included,"EXEMPT"),20120,false)).toMatchObject({taxCategory:"NO_VAT",vatAmount:0,totalAmount:20120});
    expect(calculateTax({...base,vatMode:"EXCLUSIVE",taxCategory:"TAXABLE"},10000,true).totalAmount).toBe(11000);
    expect(splitGross(11000,"INCLUDED")).toEqual({vat:1000,supply:10000});
  });
  it("does not classify historical zero tax as reviewed",()=>{
    expect(vatReady(doc)).toBe(false);
    expect(vatDocument(doc,"stamp",false)).toMatchObject({reviewed:false,method:"캐시카드(즉시출금)",items:[{category:"PENDING"}]});
    expect(paymentLabel({...doc,cardSettlementMode:"CARD_BILLING"})).toBe("신용카드(후불결제)");
    expect(accountDisplay("운영비 > 복리후생비","식대·간식비")).toBe("복리후생비(식대)");
    expect(accountDisplay("복리후생비(식대)","식대")).toBe("복리후생비(식대)");
  });
  it("requires a decision, receipt, valid total, open period and VAT asset when applicable",()=>{
    const r=vatDocument(doc,"stamp",false);
    const edit={items:[{...r.items[0],vat:1829,category:"TAXABLE" as const}],files:[file]};
    expect(vatIssue(r,edit,true)).toBe("");
    expect(vatIssue(r,edit,false)).toMatch(/계정/);
    expect(vatIssue({...r,locked:true},edit,true)).toMatch(/마감/);
    expect(vatIssue({...r,gross:100},edit,true)).toMatch(/합계/);
    expect(vatIssue(r,{...edit,files:[]},true)).toMatch(/증빙/);
    expect(vatIssue(r,{...edit,items:r.items},true)).toMatch(/구분/);
    expect(taxValid(11000,1000,"NON_DEDUCTIBLE","INCLUDED")).toBe(true);
    expect(taxValid(11000,1000,"NO_VAT","EXEMPT")).toBe(false);
    expect(taxValid(11000,2000,"TAXABLE","MANUAL")).toBe(false);
  });
  it("separates receipt recognition and tax verification",()=>{
    expect(extractEvidenceText("현금카드\n면세금액 2,000원\n부가가치세 1,000원\n결제금액 13,000원"))
      .toMatchObject({cardMethod:"현금카드",exemptAmount:2000,vatAmount:1000,totalAmount:13000});
    expect(compareReceipts([file],20120,1829)).toBe("증빙 금액 일치");
    expect(compareReceipts([file],20120,0)).toBe("증빙 부가세 불일치");
    expect(compareReceipts([file],20000,1829)).toBe("증빙 총액 불일치");
  });
});

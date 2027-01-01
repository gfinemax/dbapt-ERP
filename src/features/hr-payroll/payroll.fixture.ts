import type { Entry, Person, Snapshot, Source } from "./hr-payroll-data";

export const person: Person = { id:"staff",name:"테스트직원",title:"이사",aliases:"장이사",active:true,self:false };
export const source: Source = { id:"bank",date:"2026-07-01",description:"장이사급여",recipient:null,
  amount:3500000,account:null,documents:[],valid:true,stamp:"s",links:[] };
export const entry: Entry = { id:"entry",period:"2026-07-01",person:"staff",kind:"salary",installment:1,
  budget_code:"LABOR-STAFF",gross:3500000,tax:0,insurance:0,other:0,prior_ref:"",note:"" };
export const fixture: Snapshot = {
  revision:2, people:[person], rates:[
    { person:"staff",effective:"2026-01-01",gross:2300000,code:"LABOR-STAFF",basis:"예산안" },
    { person:"staff",effective:"2026-07-01",gross:3500000,code:"LABOR-STAFF",basis:"예산안" },
  ], entries:[entry], bank:[source], budgets:[{id:"b",code:"LABOR-STAFF",status:"CONFIRMED",amount:27600000,used:0}],
  proposal:null, history:[],
};

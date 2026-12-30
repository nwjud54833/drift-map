import v1 from '../public/product/order.v1.json';
import v2 from '../public/product/order.v2.json';
export {v1,v2};
export const fps=30, duration=1800;
export const boundaries=[0,210,390,600,780,1200,1440,1620,1800];
export const copy=["Your checkout works.","Then the API changes.","No error.","Just the wrong price.","Catch breaking API changes.","Caught before merge.","Workbench. CLI.","GitHub Actions. VS Code.","driftmap.in","Free to run locally."];
export const command="npx driftmap-cli compare order.v1.json order.v2.json";
export const report:string[]=[
  "driftmap compare  order.v1.json → order.v2.json",
  "response · fail on breaking",
  "  3 breaking   1 warning   0 safe   0 info        RESULT: FAIL (exit 1)",
  "",
  "  [!!] BREAKING (3)",
  "    POINTER       CHANGE                  BEFORE  AFTER",
  "    /currency     Required field removed  string  missing",
  "    /customer_id  Required field removed  number  missing",
  "    /total        Type changed            number  string",
  "",
  "  [~ ] WARNING (1)",
  "    POINTER      CHANGE                BEFORE  AFTER",
  "    /customerId  Optional field added  absent  number"
];
export const commentRows:string[][]=[
  [
    "BREAKING",
    "/currency",
    "Required field removed",
    "string",
    "missing",
    "The field existed in the baseline contract but is absent from all candidate samples. For response compatibility this is classified as breaking."
  ],
  [
    "BREAKING",
    "/customer_id",
    "Required field removed",
    "number",
    "missing",
    "The field existed in the baseline contract but is absent from all candidate samples. For response compatibility this is classified as breaking."
  ],
  [
    "BREAKING",
    "/total",
    "Type changed",
    "number",
    "string",
    "The inferred JSON kind changed from number to string. Any kind-set difference is conservatively classified as breaking."
  ],
  [
    "WARNING",
    "/customerId",
    "Optional field added",
    "absent",
    "number",
    "The field appears in candidate samples (1/1). Sample inference considers it required. For response compatibility this is classified as warning."
  ]
];
export const checkFail=1320, prTitle="Update order response";
export const keystrokes=Array.from(command,(_,i)=>782+Math.round(i*75/(command.length-1)+Math.sin(i*0.7)*0.48));
export const typed=(f:number)=>keystrokes.filter(k=>k<=f).length;
export const workflow=['- uses: nwjud54833/drift-map@bfc3984a2c5090d684ed214db5553bd133265cc7','  with:', '    baseline-path: order.v1.json','    candidate-path: order.v2.json','    fail-on: breaking','    github-token: ${{ secrets.GITHUB_TOKEN }}'];
export const filters=['All 4','Breaking 3','Warning 1','Safe 0','Info 0'];
export const radar=[
 ['/currency','Breaking · removed','string → missing'],
 ['/customer_id','Breaking · removed','number → missing'],
 ['/total','Breaking · type narrowed','number → string'],
 ['/customerId','Warning · added required','absent → number']
];

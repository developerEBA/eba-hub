/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const ts=require("typescript");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const model={};
vm.runInNewContext(compile(read("src/app/dashboard/approvals/department-approval-types.ts")),{exports:model});
const fieldsCode=compile(read("src/app/dashboard/approvals/request-fields.tsx"));
const departments=model.approvalDepartments.map(id=>({id,label:id}));
function walk(node, fn){
  if (!node || typeof node!=="object") return;
  if(Array.isArray(node)){for(const child of node)walk(child,fn);return;}
  fn(node);
  walk(node.props?.children,fn);
}
function find(node,predicate){let match;walk(node,c=>{if(!match&&predicate(c))match=c;});return match;}
function options(node){const values=[];walk(node,c=>{if(c.type==="option"&&c.props.value)values.push(c.props.value);});return values;}
const uuid=(n)=>`10000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const available=[{id:uuid(1),name:"Department head",role:"HOD"},{id:uuid(2),name:"Administrator",role:"Admin"},{id:uuid(3),name:"Executive",role:"CEO"}];
function harness(sender){
  const slots=[],refs=[],requests=[];
  let s=0,r=0;
  const react={
    useState(initial){const i=s++;if(!(i in slots))slots[i]=initial;return [slots[i],next=>{slots[i]=typeof next==="function"?next(slots[i]):next;}];},
    useRef(initial){const i=r++;refs[i]??={current:initial};return refs[i];},
    useEffect(){},
  };
  const jsx=(type,props)=>({type,props});
  const exports={};
  const fetch=(url,config)=>new Promise(resolve=>requests.push({url,config,resolve}));
  vm.runInNewContext(fieldsCode,{exports,require:name=>name==="react"?react:name==="react/jsx-runtime"?{jsx,jsxs:jsx}:name==="./department-approval-types"?model:undefined,fetch,AbortController});
  const render=()=>{s=0;r=0;return exports.ApprovalRequestFields({departments,sender,busy:false});};
  const control=name=>find(render(),el=>el.props?.name===name);
  const selectDepartment=department=>control("department").props.onChange({target:{value:department}});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  return {render,control,selectDepartment,requests,tick};
}
test("six departments expose exactly the five approved categories and Others, plus separate common staff requests",()=>{
  assert.equal(departments.length,6);
  const all=new Set();
  for(const {id} of departments){
    const set=model.departmentApprovalOptions(id);
    assert.equal(set.length,6);
    assert.equal(set.at(-1)[0],"other");assert.equal(set.at(-1)[1],"Others");
    for(const [code,label] of set.slice(0,5)){
      assert.ok(label.endsWith("approval"));
      assert.ok(!all.has(code));all.add(code);
      assert.equal(model.isDepartmentApprovalType(id,code),true);
      for(const other of departments.filter(d=>d.id!==id))assert.equal(model.isDepartmentApprovalType(other.id,code),false);
    }
    for(const general of ["leave","sick","absence"])assert.equal(model.isDepartmentApprovalType(id,general),true);
    for(const legacy of ["graphics","marketing","website"])assert.equal(model.isDepartmentApprovalType(id,legacy),false);
  }
  assert.equal(all.size,30);assert.equal(model.isDepartmentApprovalType("unknown","other"),false);
});
test("sender role limits visible recipients and Others gives a custom title; stale department fetch cannot override current selection",async()=>{
  for(const [sender,expected] of [["employee",available],["hod",available.slice(1)],["admin",available.slice(2)]]){
    const h=harness(sender);
    h.selectDepartment("graphics");
    assert.deepEqual(options(h.control("requestType")).slice(0,6),Array.from(model.departmentApprovalOptions("graphics"),a=>a[0]));
    h.selectDepartment("events");
    assert.equal(h.requests[0].config.signal.aborted,true);
    h.requests[1].resolve({ok:true,json:async()=>({reviewers:available})});await h.tick();
    h.requests[0].resolve({ok:true,json:async()=>({reviewers:[{...available[0],id:uuid(4)}]})});await h.tick();
    assert.deepEqual(options(h.control("assignedReviewerId")),expected.map(r=>r.id));
    assert.deepEqual(options(h.control("requestType")).slice(0,6),Array.from(model.departmentApprovalOptions("events"),a=>a[0]));
    if(sender==="admin")assert.equal(h.control("assignedReviewerId").props.value,uuid(3));
    else assert.equal(h.control("assignedReviewerId").props.value,"");
    h.control("requestType").props.onChange({target:{value:"other"}});
    assert.ok(find(h.render(),el=>el.type==="label"&&Array.isArray(el.props.children)&&el.props.children.includes("What do you need approval for?")));
    assert.equal(h.control("title").props.required,true);
    h.control("requestType").props.onChange({target:{value:"leave"}});
    assert.equal(h.control("startDate").props.required,true);
    assert.equal(h.control("endDate").props.required,true);
    assert.equal(h.control("files").props.required,true);
  }
});
test("failed or empty reviewer lookup preserves a retry/empty state and no selectable approver",async()=>{
  const h=harness("employee");h.selectDepartment("marketing");
  h.requests[0].resolve({ok:false});await h.tick();
  assert.ok(find(h.render(),el=>el.props?.role==="alert"));
  assert.deepEqual(options(h.control("assignedReviewerId")),[]);
  const retry=find(h.render(),el=>el.type==="button"&&el.props.children==="Retry");retry.props.onClick();
  h.requests[1].resolve({ok:true,json:async()=>({reviewers:[]})});await h.tick();
  assert.ok(find(h.render(),el=>el.props?.role==="status"));
  assert.deepEqual(options(h.control("assignedReviewerId")),[]);
});

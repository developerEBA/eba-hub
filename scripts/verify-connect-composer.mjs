import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";

const jsx=(type,props)=>({type,props});
const flatten=(value)=>Array.isArray(value)?value.flatMap(flatten):value&&typeof value==="object"?[value,...flatten(value.props?.children)]:[];
const icon=()=>null;
function load(file,deps){
 const exports={};
 const source=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function("require","exports",source)(name=>{assert.ok(name in deps,name);return deps[name];},exports);
 return exports;
}
function render(body,{pending=false,error=null,response=null}={}){
 let bodyValue=body, calls=[];
 const composerModule=load("src/app/dashboard/connect/chat-controls.tsx",{
  "next/image":{},"next/navigation":{}, "react/jsx-runtime":{jsx,jsxs:jsx,Fragment:"fragment"},
  "react":{useState:v=>[v,()=>{}],useRef:v=>({current:v}),useEffect:()=>{},useActionState:fn=>[error,fn,pending]},
  "./actions":{sendConnectMessage:async(_,form)=>{calls.push({id:form.get("clientId"),body:form.get("body"),conversation:form.get("conversation")});return typeof response==="function"?response():response;}},
  "./mentions":{encodeMentions:value=>value},"../navigation":{DashboardIcon:icon},"./active-chat-presence":{},"./app-presence":{PresenceAvatar:icon,useAppOnline:()=>false},
 });
 const control=name=>({type:"button",props:{type:"button","aria-label":name}});
 const form=composerModule.ConnectComposer({conversation:"fixture-room",body,setBody:v=>{bodyValue=v;},members:[],
  attachmentControl:control("Attach a file"),emojiControl:control("Stickers and emojis"),voiceControl:control("Record voice note"),closePicker(){}});
 const bar=flatten(form).find(n=>n.props?.className==="eba-connect__message-bar");
 const field=flatten(bar).find(n=>n.type==="textarea");
 const send=flatten(bar).find(n=>n.props?.className==="eba-connect__send-icon");
 return {form,bar,field,send,calls,bodyValue:()=>bodyValue};
}
test("composer renders native form controls in visual and keyboard order, with an icon-only accessible send",()=>{
 const {bar,send}=render("Hello");
 assert.deepEqual(bar.props.children.map(n=>n.type),["button","textarea","button","button","button"]);
 assert.equal(send.props.type,"submit");
 assert.equal(send.props["aria-label"],"Send message");
 assert.equal(send.props.disabled,false);
 assert.equal(send.props.children.type,icon);
 assert.equal(render("  ").send.props.disabled,true);
 assert.equal(render("Hello",{pending:true}).send.props.disabled,true);
});
test("Enter submits without breaking Shift+Enter or an IME composing a message",()=>{
 const {field}=render("Hello");
 let submits=0,prevented=0;
 const event={key:"Enter",shiftKey:false,nativeEvent:{isComposing:false},preventDefault(){prevented++;},currentTarget:{form:{requestSubmit(){submits++;}}}};
 field.props.onKeyDown(event);assert.equal(submits,1);assert.equal(prevented,1);
 field.props.onKeyDown({...event,shiftKey:true});assert.equal(submits,1);
 field.props.onKeyDown({...event,nativeEvent:{isComposing:true}});assert.equal(submits,1);
});
test("failed text submission retains draft and retry ID; success clears draft",async()=>{
 let attempts=0;
 const {form,calls,bodyValue}=render("Synthetic message",{response:()=>++attempts===1?"Try again":null});
 const send=async()=>{const data=new FormData();data.set("conversation","fixture-room");return form.props.action(null,data);};
 assert.equal(await send(),"Try again");assert.equal(bodyValue(),"Synthetic message");
 assert.equal(await send(),null);assert.equal(bodyValue(),"");
 assert.equal(calls[0].id,calls[1].id);assert.equal(calls[0].body,"Synthetic message");
});
test("layout anchors attachment and emoji popovers inside the message bar without absolutely positioning Send",()=>{
 const css=fs.readFileSync("src/app/dashboard/dashboard.css","utf8");
 assert.match(css,/\.eba-connect__message-bar\s*\{[^}]*position:relative;[^}]*grid-template-columns:/s);
 assert.match(css,/\.eba-connect__message-bar\s+\.eba-connect__attachment-picker\s*\{[^}]*inset-inline-start:0;[^}]*inset-inline-end:auto;/s);
 assert.match(css,/\.eba-connect__message-bar\s+\.eba-connect__reactions\s*\{[^}]*inset-inline-start:auto;[^}]*inset-inline-end:0;/s);
 assert.match(css,/\.eba-connect__message-bar\s*>\s*\.eba-connect__send-icon\s*\{[^}]*position:static;/s);
});

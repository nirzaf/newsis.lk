import Medusa from "@medusajs/js-sdk"
import { Button, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { Role } from "../../centre/types"

declare const __BACKEND_URL__: string
const sdk=new Medusa({baseUrl:__BACKEND_URL__ ?? "/",auth:{type:"session"}})
const roles = {none:"No access",viewer:"Viewer",editor:"Content editor",manager:"Marketing manager",admin:"Administrator"}
type Grant = Role | "none"
type State = {
  actor:string
  revision:number
  users:{id:string;name:string;role:Grant}[]
  changes:{revision:number;actor:string;subject:string;previous:Grant;role:Grant;createdAt:string}[]
}
const resource="/admin/storefront/access"

function Team() {
  const client=useQueryClient()
  const prompt=usePrompt()
  const [query,setQuery]=useState("")
  const [edits,setEdits]=useState<Record<string,Grant>>({})
  const {data,isPending,isError,refetch}=useQuery({
    queryKey:[resource],queryFn:()=>sdk.client.fetch<State>(resource),retry:false,
  })
  const change=useMutation({
    mutationFn:(body:{subject:string;role:Grant;revision:number})=>sdk.client.fetch<State>(resource,{method:"POST",body}),
    onSuccess:value=>{
      client.setQueryData([resource],value)
      setEdits({})
      toast.success("Storefront access updated")
    },
    onError:()=>{toast.error("Could not change access. Check the latest roles and retry.");void refetch()},
  })
  if(isPending) return <Text size="small" role="status">Loading team…</Text>
  if(isError || !data) return <Button variant="secondary" onClick={()=>refetch()}>Retry loading team</Button>
  const person=(id:string)=>data.users.find(u=>u.id===id)?.name || id
  async function apply(subject:string,role:Grant,revision:number) {
    const yes=await prompt({title:"Change Storefront access?",description:person(subject)+" will have the following Storefront permission — "+roles[role]+". Other Medusa permissions stay unchanged.",confirmText:"Change access",cancelText:"Cancel"})
    if(yes) change.mutate({subject,role,revision})
  }
  return <div className="flex flex-col gap-3 pt-3">
    <Text size="small" className="text-ui-fg-subtle">Viewers can preview. Editors can prepare drafts and upload media. Managers can also publish and manage promotions. Administrators can change access and remove unused files.</Text>
    {data.users.length>6 && <input className="rounded-md border p-2" type="search" aria-label="Search team" placeholder="Search team" value={query} onChange={e=>setQuery(e.target.value)}/>}
    {data.users.filter(u=>u.name.toLowerCase().includes(query.toLowerCase())).map(u=>
      <div className="flex flex-wrap items-center gap-2 border-b pb-2" key={u.id}>
        <Text className="flex-1 break-words" size="small">{u.name}{u.id===data.actor ? " (you)" : ""}</Text>
        {u.id===data.actor ? <Text size="small">{roles[u.role]}</Text> : <>
          <select aria-label={"Access for "+u.name} className="rounded-md border bg-ui-bg-field p-2 text-sm"
            value={edits[u.id]??u.role} onChange={e=>setEdits({...edits,[u.id]:e.target.value as Grant})}>
            {Object.entries(roles).map(([role,label])=><option key={role} value={role}>{label}</option>)}
          </select>
          <Button size="small" variant="secondary" disabled={change.isPending||!edits[u.id]||edits[u.id]===u.role}
            onClick={()=>apply(u.id,edits[u.id],data.revision)}>Apply</Button>
        </>}
      </div>)}
    <Heading level="h3">Recent access changes</Heading>
    {data.changes.map(c=><Text key={c.revision} size="small" className="text-ui-fg-subtle">
      {new Date(c.createdAt).toLocaleString("en-GB",{timeZone:"Asia/Colombo"})} · {person(c.actor)} · {person(c.subject)} · {roles[c.previous]} → {roles[c.role]}
    </Text>)}
  </div>
}

export default function StorefrontAccess() {
  const [open,setOpen]=useState(false)
  return <details className="bg-ui-bg-base shadow-elevation-card-rest rounded-lg p-4" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Team access</summary>
    {open && <Team/>}
  </details>
}

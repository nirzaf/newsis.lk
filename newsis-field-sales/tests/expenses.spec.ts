import { expect, test } from '@playwright/test'

test('rep saves synthetic receipt offline, retries the original UUID and receives approval automatically', async ({page, context}) => {
  await page.setViewportSize({width:390,height:850})
  await page.clock.install({ time: new Date('2026-12-31T07:30:00Z') })
  const category = {id:'fuel',label:'Fuel',enabled:true,limit:30000,approvalRequired:false,autoApprove:null,receiptRequired:true,editPending:false,resubmitRejected:true}
  const sent: {id:string;mutationId:string;amount:number;receipt:string;date:string;description:string;category:string}[] = []
  let approved = false, drop = true, salePushes = 0
  const confirmed = () => sent.length ? [{
    id:sent[0].id,agent:'seller',salesperson:'Seller',category:'fuel',categoryLabel:'Fuel',date:sent[0].date,
    amount:sent[0].amount,description:sent[0].description,status:approved?'Approved':'Pending',
    revision:approved?2:1,hasReceipt:true,reason:approved?'Approved by manager':'Exceeds category review limit',
  }] : []
  await page.route('**/api/**', async route => {
    const method = new URL(route.request().url()).pathname.split('.').pop()
    let message: unknown = {}
    if (method === 'session') message = {user:'seller',roles:['Field Salesperson'],csrfToken:'fixture'}
    if (method === 'register') message = {status:'Active',openSession:'shift'}
    if (method === 'bootstrap') message = {
      user:'seller',salesperson:'Seller',route:'North',warehouse:'Van',
      products:[{sku:'X',name:'Sample',unit:'pc',group:'Goods',price:10000,stock:10}],customers:[],invoices:[],
    }
    if (method === 'expense_snapshot') message = {enabled:true,newEntriesAllowed:true,categories:[category],expenses:confirmed()}
    if (method === 'expense_submit') {
      const {entry} = route.request().postDataJSON(); sent.push(entry)
      if (drop) { drop=false; return route.abort('failed') }
      message = {mutationId:entry.mutationId,expense:confirmed()[0]}
    }
    if (method === 'push') salePushes++
    await route.fulfill({json:{message}})
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button',{name:'Sign in'}).click()
  await page.getByRole('button',{name:'More',exact:true}).click()
  await page.getByRole('button',{name:'Expenses',exact:true}).click()
  await page.getByRole('combobox',{name:'Category',exact:true}).selectOption('fuel')
  await page.getByLabel('Amount (LKR)').fill('400.25')
  await page.getByLabel('Description').fill('Synthetic receipt')
  await page.getByRole('button',{name:'Save expense',exact:true}).click()
  await expect(page.getByText('Attach a receipt photograph.')).toBeVisible()
  await page.getByLabel('Upload receipt image').setInputFiles({ name:'synthetic.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XgmQAAAAASUVORK5CYII=','base64') })
  await expect(page.getByRole('button',{name:'Remove new photograph'})).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button',{name:'Save expense',exact:true}).click()
  await expect(page.getByText('Saved locally · not yet confirmed')).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.getByRole('button',{name:'Home',exact:true}).click()
  await expect(page.locator('button.nf-status')).toContainText('0 pending')
  await page.getByRole('button',{name:'More',exact:true}).click()
  await page.getByRole('button',{name:'Expenses',exact:true}).click()
  await expect(page.getByText('Saved locally · not yet confirmed')).toBeVisible()
  await context.setOffline(false)
  await expect.poll(()=>sent.length).toBe(1)
  await page.clock.fastForward(18_000)
  await expect.poll(()=>sent.length).toBe(2)
  expect(sent[0]).toEqual(sent[1])
  expect(sent[0].amount).toBe(40025)
  expect(sent[0].receipt).toMatch(/^data:image\/jpeg;base64,/)
  await expect(page.getByText(/Pending · revision 1/)).toBeVisible()
  approved=true
  await page.clock.fastForward(65_000)
  await expect(page.getByText(/Approved · revision 2/)).toBeVisible()
  expect(salePushes).toBe(0)
})

test('manager reviews expenses and rejection needs a reason', async ({page}) => {
  const category = {id:'fuel',label:'Fuel',enabled:true,limit:null,approvalRequired:true,autoApprove:null,receiptRequired:false,editPending:false,resubmitRejected:true}
  const entry = {id:'2a2d21b6-87c1-40de-a21b-89f351dd749f',agent:'seller',salesperson:'Seller',category:'fuel',categoryLabel:'Fuel',date:'2026-12-31',amount:10000,description:'Mock expense',status:'Pending',revision:1,hasReceipt:false,reason:'Approval required'}
  const decisions: unknown[] = []
  await page.route('**/api/**', async route => {
    const method = new URL(route.request().url()).pathname.split('.').pop()
    let message:unknown = {}
    if(method==='session')message={user:'manager',roles:['Field Sales Manager'],csrfToken:'fixture'}
    if(method==='dashboard')message={asOf:new Date().toISOString(),expenseAvailable:true,transactions:[],sessions:[],visits:[],devices:[],stock:[],routes:[]}
    if(method==='expense_admin')message={available:true,enabled:true,canApprove:true,categories:[category]}
    if(method==='expense_report')message={entries:[entry],totalCents:'10000',totals:{Daily:[{label:'2026-12-31',count:1,cents:'10000'}]}}
    if(method==='expense_decide'){
      const body=route.request().postDataJSON();decisions.push(body)
      message={mutationId:body.mutationId,expense:{...entry,status:'Rejected',revision:2}}
    }
    await route.fulfill({json:{message}})
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('manager')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button',{name:'Sign in'}).click()
  await page.getByRole('button',{name:'Expenses',exact:true}).click()
  await page.getByRole('button',{name:'Review',exact:true}).click()
  await page.getByRole('button',{name:'Reject expense',exact:true}).click()
  await expect(page.getByText('Enter a rejection reason.')).toBeVisible()
  await page.getByLabel('Decision reason').fill('Needs itemised receipt')
  await page.getByRole('button',{name:'Reject expense',exact:true}).click()
  await expect(page.getByText('Expense decision confirmed.',{exact:false})).toBeVisible()
  expect(decisions).toHaveLength(1)
})

test('new entry pause holds the exact unsynced original without retry spam, then resumes it after reopening', async ({page,context}) => {
  await page.setViewportSize({width:390,height:850})
  await page.clock.install({ time:new Date('2026-12-31T07:30:00Z') })
  const category={id:'fuel',label:'Fuel',enabled:true,limit:null,approvalRequired:true,autoApprove:null,receiptRequired:false,editPending:true,resubmitRejected:true}
  let paused=false, salePushes=0
  const sent: unknown[]=[]
  let confirmed: unknown[]=[]
  await page.route('**/api/**',async route=>{
    const method=new URL(route.request().url()).pathname.split('.').pop()
    let message:unknown={}
    if(method==='session')message={user:'seller',roles:['Field Salesperson'],csrfToken:'fixture'}
    if(method==='register')message={status:'Active',openSession:'shift'}
    if(method==='bootstrap')message={user:'seller',salesperson:'Seller',route:'North',warehouse:'Van',products:[],customers:[],invoices:[]}
    if(method==='expense_snapshot')message={enabled:true,newEntriesAllowed:!paused,categories:[category],expenses:confirmed}
    if(method==='expense_submit'){
      const {entry}=route.request().postDataJSON()
      sent.push(entry)
      if(paused) return route.fulfill({status:423,json:{exception:'ExpenseNewEntriesPaused'}})
      const row={id:entry.id,agent:'seller',salesperson:'Seller',category:entry.category,categoryLabel:'Fuel',date:entry.date,
        amount:entry.amount,description:entry.description,status:'Pending',revision:1,hasReceipt:false,reason:'Approval required'}
      confirmed=[row]
      message={mutationId:entry.mutationId,expense:row}
    }
    if(method==='push')salePushes++
    await route.fulfill({json:{message}})
  })
  await page.goto('/')
  await page.locator('[name=username]').fill('seller')
  await page.locator('[name=password]').fill('fixture')
  await page.getByRole('button',{name:'Sign in'}).click()
  await page.getByRole('button',{name:'More',exact:true}).click()
  await page.getByRole('button',{name:'Expenses',exact:true}).click()
  await page.getByRole('combobox',{name:'Category',exact:true}).selectOption('fuel')
  await page.getByLabel('Amount (LKR)').fill('42.50')
  await page.getByLabel('Description').fill('Saved before pause')
  await context.setOffline(true)
  await page.getByRole('button',{name:'Save expense',exact:true}).click()
  await expect(page.getByText('Saved locally · not yet confirmed')).toBeVisible()
  expect(sent).toHaveLength(0)
  paused=true
  await context.setOffline(false)
  await expect(page.getByText('Saved locally · held until new expense entry reopens')).toBeVisible()
  await expect(page.getByRole('button',{name:'Save expense',exact:true})).toHaveCount(0)
  await page.clock.fastForward(120_000)
  await expect(page.getByText('Saved locally · held until new expense entry reopens')).toBeVisible()
  expect(sent).toHaveLength(1)
  paused=false
  await page.getByRole('button',{name:'Refresh expense status'}).click()
  await expect(page.getByText(/Pending · revision 1/)).toBeVisible()
  expect(sent).toHaveLength(2)
  expect(sent[0]).toEqual(sent[1])
  expect(salePushes).toBe(0)
})

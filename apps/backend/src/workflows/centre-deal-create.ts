import { createPromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { authorize } from "../lib/centre"
import { prepareDeal, type DealInput } from "../lib/centre-deal-rules"

type Input = { deal: DealInput; actor: string }

const prepare = createStep("newsis-prepare-deal", async ({ deal, actor }: Input, { container }) => {
  await authorize(container, actor, "publish")
  return new StepResponse(await prepareDeal(container, deal, actor))
})

// The nested campaign is created in the native promotion transaction. A
// duplicate code cannot leave behind a separate campaign or budget.
export const createCentreDeal = createWorkflow("newsis-create-deal", function (input: Input) {
  const promotion = prepare(input)
  const promotions = createPromotionsWorkflow.runAsStep({ input: { promotionsData: [promotion] } })
  return new WorkflowResponse(promotions)
})

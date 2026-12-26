import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { orderSms, type SmsRequest } from "../lib/order-sms"

type Request = Required<SmsRequest>

const queue = createStep("queue-order-confirmation-sms", async (input: Request, { container }) =>
  new StepResponse(await orderSms(container, input))
)

export const requestOrderSms = createWorkflow("request-order-confirmation-sms", (input: Request) =>
  new WorkflowResponse(queue(input))
)

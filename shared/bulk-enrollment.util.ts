import type { IDataObject, IExecuteFunctions, INodeExecutionData } from "n8n-workflow";

import { readUpsertContact } from "./contact-fields.util.ts";
import type {
  AgentWorkflowIds,
  BulkUpsertContactsResult,
  UpsertContactBody,
} from "./harmony-api.types.ts";
import { failureJson, findAgentWorkflowId, harmonyApiRequest } from "./harmony-api.util.ts";

const BULK_CONTACTS_LIMIT = 1000;

interface PendingContact {
  itemIndex: number;
  contact: UpsertContactBody;
}

function groupByAgent({
  context,
  results,
}: {
  context: IExecuteFunctions;
  results: IDataObject[];
}): Map<string, PendingContact[]> {
  const contactsByAgent = new Map<string, PendingContact[]>();

  for (let itemIndex = 0; itemIndex < context.getInputData().length; itemIndex++) {
    try {
      const agentId = context.getNodeParameter("agentId", itemIndex) as string;
      const pending = contactsByAgent.get(agentId) ?? [];

      pending.push({ itemIndex, contact: readUpsertContact({ context, itemIndex }) });
      contactsByAgent.set(agentId, pending);
    } catch (error) {
      if (!context.continueOnFail()) throw error;

      results[itemIndex] = failureJson({ error });
    }
  }

  return contactsByAgent;
}

async function sendBatch({
  context,
  agentId,
  batch,
  agentWorkflowIds,
  results,
}: {
  context: IExecuteFunctions;
  agentId: string;
  batch: PendingContact[];
  agentWorkflowIds: AgentWorkflowIds;
  results: IDataObject[];
}): Promise<void> {
  const itemIndex = batch[0]?.itemIndex ?? 0;

  const workflowId =
    agentWorkflowIds.get(agentId) ?? findAgentWorkflowId({ context, itemIndex, agentId });

  agentWorkflowIds.set(agentId, workflowId);

  const result = await harmonyApiRequest<BulkUpsertContactsResult>({
    context,
    itemIndex,
    request: {
      method: "POST",
      path: "/api/v1/contacts/bulk",
      body: {
        assignmentOptions: { workflowId: await workflowId },
        contacts: batch.map(({ contact }) => contact),
      },
    },
  });

  const rejections = new Map(result.rejected.map(({ index, reason }) => [index, reason]));

  batch.forEach(({ itemIndex: batchItemIndex, contact }, position) => {
    const reason = rejections.get(position);

    results[batchItemIndex] = {
      accepted: reason === undefined,
      ...(reason === undefined ? {} : { reason }),
      agentId,
      sourceKind: contact.sourceKind,
      externalId: contact.externalId,
    };
  });
}

export async function addManyToAgent({
  context,
  agentWorkflowIds,
}: {
  context: IExecuteFunctions;
  agentWorkflowIds: AgentWorkflowIds;
}): Promise<INodeExecutionData[]> {
  const results: IDataObject[] = [];

  for (const [agentId, pending] of groupByAgent({ context, results })) {
    for (let start = 0; start < pending.length; start += BULK_CONTACTS_LIMIT) {
      const batch = pending.slice(start, start + BULK_CONTACTS_LIMIT);

      try {
        await sendBatch({ context, agentId, batch, agentWorkflowIds, results });
      } catch (error) {
        if (!context.continueOnFail()) throw error;

        for (const { itemIndex } of batch) results[itemIndex] = failureJson({ error });
      }
    }
  }

  return results.map((json, item) => ({ json, pairedItem: { item } }));
}

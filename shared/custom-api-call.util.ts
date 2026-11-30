import {
  NodeOperationError,
  type GenericValue,
  type IDataObject,
  type IExecuteFunctions,
} from "n8n-workflow";

import type { HarmonyHttpMethod, HarmonyRequest } from "./harmony-api.types.ts";
import { harmonyApiRequest } from "./harmony-api.util.ts";

const HARMONY_API_PATH = /^\/api\/v\d+\//;
const METHODS_WITH_BODY: HarmonyHttpMethod[] = ["POST", "PUT", "PATCH"];

interface QueryParameter {
  name: string;
  value: string;
}

function readQuery({
  context,
  itemIndex,
}: {
  context: IExecuteFunctions;
  itemIndex: number;
}): HarmonyRequest["qs"] {
  const parameters = context.getNodeParameter(
    "queryParameters.parameter",
    itemIndex,
    [],
  ) as QueryParameter[];

  const query: Record<string, string | string[]> = {};
  for (const { name, value } of parameters.filter((parameter) => parameter.name !== "")) {
    const existing = query[name];
    query[name] = existing === undefined ? value : [...[existing].flat(), value];
  }

  return query;
}

function readBody({
  context,
  itemIndex,
}: {
  context: IExecuteFunctions;
  itemIndex: number;
}): object {
  const body = context.getNodeParameter("body", itemIndex, "{}") as string | object;
  if (typeof body !== "string") return body;

  try {
    return JSON.parse(body) as object;
  } catch {
    throw new NodeOperationError(context.getNode(), "Body is not valid JSON", { itemIndex });
  }
}

function toItem({ value }: { value: unknown }): IDataObject {
  if (typeof value === "object" && value !== null) return value as IDataObject;

  return value === undefined || value === "" ? {} : { value: value as GenericValue };
}

function toItems({ response }: { response: unknown }): IDataObject | IDataObject[] {
  return Array.isArray(response)
    ? response.map((value: unknown) => toItem({ value }))
    : toItem({ value: response });
}

export async function customApiCall({
  context,
  itemIndex,
}: {
  context: IExecuteFunctions;
  itemIndex: number;
}): Promise<IDataObject | IDataObject[]> {
  const method = context.getNodeParameter("method", itemIndex) as HarmonyHttpMethod;
  const path = (context.getNodeParameter("path", itemIndex) as string).trim();

  if (!HARMONY_API_PATH.test(path)) {
    throw new NodeOperationError(
      context.getNode(),
      `Path must be a Harmony API path that starts with /api/v1/, such as /api/v1/contacts. Got: ${path}`,
      { itemIndex },
    );
  }

  const response = await harmonyApiRequest<unknown>({
    context,
    itemIndex,
    request: {
      method,
      path,
      qs: readQuery({ context, itemIndex }),
      ...(METHODS_WITH_BODY.includes(method) ? { body: readBody({ context, itemIndex }) } : {}),
    },
  });

  return toItems({ response });
}

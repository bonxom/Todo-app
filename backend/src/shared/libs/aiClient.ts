import { OpenAI } from "openai";
import { usageFetch } from "./aiUsage.js";
import { getAiApiKey, getAiBaseUrl } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import { AI_ERROR } from "../errors/definitions/aiErrors.js";

let client: OpenAI | undefined;

export const getAiClient = (): OpenAI => {
  if (!client) {
    const apiKey = getAiApiKey();
    const baseURL = getAiBaseUrl();

    if (!apiKey) {
      throw new AppError(AI_ERROR.CONFIG_MISSING);
    }

    if (!baseURL) {
      throw new AppError(AI_ERROR.CONFIG_MISSING);
    }

    client = new OpenAI({
      apiKey,
      baseURL,
      timeout: 600000,
      fetch: usageFetch,
    });
  }

  return client;
};

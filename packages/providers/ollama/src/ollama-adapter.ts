²×hº×.¶Ø^•«-ãM4¡ýw×¯Ê×¬lformed NDJSON from Ollama.");
            }
            if (event.error) throw createGatewayError("INTERNAL_ERROR", event.error);
            if (event.message?.content)
              yield { delta: { text: event.message.content }, done: false };
            if (event.message?.tool_calls?.length)
              yield {
                delta: { toolCallDelta: toToolCalls(event.message.tool_calls) },
                done: false,
              };
            if (event.done) {
              terminal = true;
              yield {
                delta: {},
                done: true,
                finishReason: mapFinishReason(event.done_reason),
                usage: {
                  inputTokens: event.prompt_eval_count ?? 0,
                  outputTokens: event.eval_count ?? 0,
                },
              };
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!terminal)
        throw createGatewayError("INTERNAL_ERROR", "Ollama stream ended without a terminal event.");
    } catch (error) {
      if (isAbortError(error))
        throw createGatewayError("TIMEOUT", `Exceeded timeoutMs=${req.timeoutMs}`);
      if (isGatewayError(error)) throw error;
      throw createGatewayError("INTERNAL_ERROR", `Ollama stream failed: ${errorMessage(error)}`);
    } finally {
      controller.abort();
      clearTimeout(timer);
    }
  }
  async healthCheck(cred: ScopedCredential): Promise<ProviderHealthSnapshot> {
    const startedAt = Date.now();
    try {
      assertCredential(cred);
      const response = await this.fetchImpl(`${this.baseUrl}/api/tags`, {
        method: "GET",
        headers: this.headers(cred),
      });
      if (!response.ok) throw mapHttpError(response.status, await response.text());
      return {
        providerId: this.id,
        healthy: true,
        latencyMs: Date.now() - startedAt,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 0,
      };
    } catch (error) {
      return {
        providerId: this.id,
        healthy: false,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 1,
        message: isGatewayError(error) ? error.message : errorMessage(error),
      };
    }
  }
  estimateCost(req: NormalizedInvocation): CostEstimate {
    const estimatedInputTokens = Math.max(
      1,
      Math.round(req.messages.reduce((sum, m) => sum + m.content.length, 0) / 4),
    );
    const estimatedOutputTokens = req.maxOutputTokens > 0 ? req.maxOutputTokens : 256;
    return {
      estimatedInputTokens,
      estimatedOutputTokens,
      estimatedCostUsd:
        (estimatedInputTokens / 1000) * this.pricing.inputPer1kTokensUsd +
        (estimatedOutputTokens / 1000) * this.pricing.outputPer1kTokensUsd,
    };
  }
  private headers(cred: ScopedCredential): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(cred.key ? { Authorization: `Bearer ${cred.key}` } : {}),
    };
  }
}

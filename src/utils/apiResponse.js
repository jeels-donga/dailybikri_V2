export const EMPTY_RESPONSE_MESSAGE =
  'The server returned an empty response. Please try again.';

/**
 * Guard a Response so `res.json()` never throws the raw browser error
 * "Failed to execute 'json' on 'Response': Unexpected end of JSON input".
 *
 * API failures such as gateway timeouts, aborted requests, HTML error pages or
 * 204 responses can leave the body empty. Callers then receive a normal error
 * envelope instead of an exception, so screens can surface `data.message`.
 */
export function guardJsonResponse(
  response,
  fallback = { success: false, message: EMPTY_RESPONSE_MESSAGE }
) {
  if (!response || typeof response.json !== 'function') return response;
  if (Object.prototype.hasOwnProperty.call(response, 'json')) return response;

  const originalJson = response.json.bind(response);

  try {
    response.json = async () => {
      try {
        return await originalJson();
      } catch (err) {
        if (err?.name === 'SyntaxError') return { ...fallback };
        throw err;
      }
    };
  } catch {
    // Response was not extensible; keep the original parser.
  }

  return response;
}

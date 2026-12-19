// Public API for @shotleybuilder/gridlite-adapter-http (#70)
export {
  HttpAdapter,
  HttpQueryClient,
  createHttpAdapter,
  createHttpQueryClient,
  type HttpAdapterOptions,
  type HttpQueryClientOptions,
  type HttpQueryAdapter,
} from "./adapter.js";
export {
  HttpAdapterError,
  MAX_ENCODED_DESCRIPTOR,
  QUERY_KINDS,
  canonicalDescriptor,
  encodeDescriptor,
  decodeDescriptor,
  requestPath,
  type Kind,
  type QueryKind,
  type DescriptorOf,
  type ResponseOf,
  type RowsResponse,
  type CountResponse,
  type DistinctResponse,
  type RangeResponse,
  type IntrospectResponse,
  type ErrorBody,
} from "./protocol.js";

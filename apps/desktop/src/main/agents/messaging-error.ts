export class AgentMessagingError extends Error {
  constructor(
    message: string,
    public code: number,
  ) {
    super(message);
  }
}

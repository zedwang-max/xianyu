import type { Queue } from "bullmq";
import type { CatalogRepository, JobRunRepository } from "@xianyu/db";
import { createJobOptions, type WorkspaceJobData } from "@xianyu/queue";

type TerminalJobStatus = "COMPLETED" | "CANCELLED" | "FAILED";
type RequestedJobStatus = TerminalJobStatus;

interface JobIdentity {
  jobRunId: string;
  workspaceId: string;
}

interface LeaseIdentity extends JobIdentity {
  workerId: string;
  fencingToken: number;
  actorId: string;
  correlationId: string;
}

interface FinishInput extends LeaseIdentity {
  requestedStatus: RequestedJobStatus;
  errorMessage?: string;
}

interface CatalogFinishInput extends FinishInput {
  batchId: string;
}

export class RetryableJobClaimError extends Error {
  readonly code = "JOB_NOT_CLAIMED_RETRYABLE";

  constructor(jobRunId: string, status?: string) {
    super(
      `Job ${jobRunId} is not terminal and could not be claimed` +
        (status ? ` (status ${status})` : ""),
    );
    this.name = "RetryableJobClaimError";
  }
}

function terminalStatus(status: string): TerminalJobStatus | undefined {
  return status === "COMPLETED" || status === "CANCELLED" || status === "FAILED"
    ? status
    : undefined;
}

export async function resolveUnclaimedJob(
  repository: JobRunRepository,
  input: JobIdentity,
): Promise<TerminalJobStatus> {
  const current = await repository.find(input.jobRunId, input.workspaceId);
  const terminal = current ? terminalStatus(current.status) : undefined;
  if (terminal) return terminal;
  throw new RetryableJobClaimError(input.jobRunId, current?.status);
}

export async function resolveJobFinish(
  repository: JobRunRepository,
  input: FinishInput,
): Promise<TerminalJobStatus> {
  const { requestedStatus, errorMessage, ...lease } = input;
  const finished = await repository.finish({
    ...lease,
    status: requestedStatus,
    ...(errorMessage === undefined ? {} : { errorMessage }),
  });
  if (finished) return finished.status as TerminalJobStatus;

  let current = await repository.find(input.jobRunId, input.workspaceId);
  if (current?.status === "CANCELLATION_REQUESTED" && requestedStatus !== "CANCELLED") {
    const cancelled = await repository.finish({ ...lease, status: "CANCELLED" });
    if (cancelled) return "CANCELLED";
    current = await repository.find(input.jobRunId, input.workspaceId);
  }

  const terminal = current ? terminalStatus(current.status) : undefined;
  if (terminal) return terminal;
  throw new RetryableJobClaimError(input.jobRunId, current?.status);
}

export async function resolveRejectedJobWrite(
  repository: JobRunRepository,
  input: LeaseIdentity,
): Promise<TerminalJobStatus> {
  const current = await repository.find(input.jobRunId, input.workspaceId);
  if (current?.status === "CANCELLATION_REQUESTED") {
    return resolveJobFinish(repository, { ...input, requestedStatus: "CANCELLED" });
  }
  const terminal = current ? terminalStatus(current.status) : undefined;
  if (terminal) return terminal;
  throw new RetryableJobClaimError(input.jobRunId, current?.status);
}

export async function resolveCatalogFinish(
  catalogRepository: CatalogRepository,
  jobRepository: JobRunRepository,
  input: CatalogFinishInput,
): Promise<TerminalJobStatus> {
  const { requestedStatus, errorMessage, ...lease } = input;
  const finished = await catalogRepository.finishImport({
    ...lease,
    status: requestedStatus,
    ...(errorMessage === undefined ? {} : { errorMessage }),
  });
  if (finished) return requestedStatus;

  let current = await jobRepository.find(input.jobRunId, input.workspaceId);
  if (current?.status === "CANCELLATION_REQUESTED" && requestedStatus !== "CANCELLED") {
    const cancelled = await catalogRepository.finishImport({
      ...lease,
      status: "CANCELLED",
    });
    if (cancelled) return "CANCELLED";
    current = await jobRepository.find(input.jobRunId, input.workspaceId);
  }

  const terminal = current ? terminalStatus(current.status) : undefined;
  if (terminal) return terminal;
  throw new RetryableJobClaimError(input.jobRunId, current?.status);
}

export async function resolveRejectedCatalogWrite(
  catalogRepository: CatalogRepository,
  jobRepository: JobRunRepository,
  input: Omit<CatalogFinishInput, "requestedStatus" | "errorMessage">,
): Promise<TerminalJobStatus> {
  const current = await jobRepository.find(input.jobRunId, input.workspaceId);
  if (current?.status === "CANCELLATION_REQUESTED") {
    return resolveCatalogFinish(catalogRepository, jobRepository, {
      ...input,
      requestedStatus: "CANCELLED",
    });
  }
  const terminal = current ? terminalStatus(current.status) : undefined;
  if (terminal) return terminal;
  throw new RetryableJobClaimError(input.jobRunId, current?.status);
}

export function createRecoveryJobId(jobRunId: string, fencingToken: number) {
  return `recovery-${jobRunId}-${fencingToken}`;
}

export async function requeueExpiredJobs(input: {
  repository: JobRunRepository;
  demoQueue: Queue<WorkspaceJobData>;
  catalogQueue: Queue<WorkspaceJobData>;
}): Promise<string[]> {
  const expired = await input.repository.listExpiredLeaseJobs();
  const requeued: string[] = [];

  for (const job of expired) {
    const recoveryJobId = createRecoveryJobId(job.id, job.fencingToken);
    const data = { jobRunId: job.id, workspaceId: job.workspaceId };
    if (job.type === "catalog-csv-import") {
      await input.catalogQueue.add("process-catalog-csv", data, createJobOptions(recoveryJobId));
      requeued.push(job.id);
      continue;
    }
    if (job.type === "demo-resumable-job") {
      await input.demoQueue.add("process-demo-items", data, createJobOptions(recoveryJobId));
      requeued.push(job.id);
    }
  }

  return requeued;
}

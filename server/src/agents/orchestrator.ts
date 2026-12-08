import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  MATCH_NOTIFICATION_THRESHOLD,
  type AgentExecutionRecord,
  type AgentName,
  type ExecutionMode,
  type FoundReportRecord,
  type InvestigationRecord,
  type LostReportRecord,
  type MatchRecord,
  type RecoveryRecord,
  type User,
  type VerificationAnswer,
  type VerificationSessionRecord,
} from '@trace/shared';
import type { AppConfig } from '../config/env.js';
import type { IBlobStore } from '../storage/blobStore.js';
import type { IRepository } from '../storage/repository.js';
import { runDetectiveMatchingAgent } from './detectiveMatching.js';
import { dispatchNotification } from './notification.js';
import {
  evaluateVerificationAnswers,
  generateVerificationChallenge,
  newSessionId,
} from './ownershipVerification.js';
import {
  confirmRecoveryHandover,
  initiateRecoveryWorkflow,
  issueFreshHandoverCode,
  scheduleRecoveryHandover,
} from './recoveryCoordinator.js';
import {
  analyzeWithFallback,
  runVisualIntelligenceAgent,
} from './visualIntelligence.js';

export interface InvestigationStreamEvent {
  type: 'investigation_updated' | 'execution_updated';
  investigationId: string;
  timestamp: string;
}

export class InvestigationOrchestrator {
  public readonly events = new EventEmitter();
  private readonly activePipelines = new Map<string, Promise<InvestigationRecord>>();

  constructor(
    private readonly repo: IRepository,
    private readonly blobStore: IBlobStore,
    private readonly config: AppConfig,
  ) {}

  async waitForInvestigation(investigationId: string): Promise<InvestigationRecord | null> {
    const pending = this.activePipelines.get(investigationId);
    if (pending) {
      await pending;
    }
    return this.repo.getInvestigationById(investigationId);
  }

  private emitUpdate(investigationId: string, type: InvestigationStreamEvent['type']) {
    this.events.emit(`investigation:${investigationId}`, {
      type,
      investigationId,
      timestamp: new Date().toISOString(),
    } satisfies InvestigationStreamEvent);
  }

  private async executeStep<T>(params: {
    investigationId: string;
    agentName: AgentName;
    stepOrder: number;
    maxAttempts?: number;
    inputSummary: string;
    executionMode: ExecutionMode;
    fn: (attempt: number) => Promise<{
      result: T;
      outputSummary: string;
      structuredOutput: Record<string, unknown>;
      actualMode?: ExecutionMode;
    }>;
  }): Promise<T> {
    const maxAttempts = params.maxAttempts ?? 2;
    const execId = `exec_${crypto.randomUUID().slice(0, 12)}`;
    const startedAt = new Date().toISOString();
    const startMs = Date.now();

    await this.repo.createAgentExecution({
      id: execId,
      investigationId: params.investigationId,
      agentName: params.agentName,
      stepOrder: params.stepOrder,
      status: 'running',
      attempt: 1,
      maxAttempts,
      startedAt,
      completedAt: null,
      durationMs: null,
      inputSummary: params.inputSummary,
      outputSummary: 'Executing...',
      structuredOutput: null,
      executionMode: params.executionMode,
      errorMessage: null,
    });
    this.emitUpdate(params.investigationId, 'execution_updated');

    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        if (attempt > 1) {
          await this.repo.updateAgentExecution(execId, {
            status: 'retrying',
            attempt,
            outputSummary: `Retrying (attempt ${attempt}/${maxAttempts})...`,
          });
          this.emitUpdate(params.investigationId, 'execution_updated');
          await new Promise((r) => setTimeout(r, 150 * attempt));
        }

        const out = await params.fn(attempt);
        const completedAt = new Date().toISOString();
        await this.repo.updateAgentExecution(execId, {
          status: 'succeeded',
          attempt,
          completedAt,
          durationMs: Date.now() - startMs,
          outputSummary: out.outputSummary,
          structuredOutput: out.structuredOutput,
          executionMode: out.actualMode ?? params.executionMode,
          errorMessage: null,
        });
        this.emitUpdate(params.investigationId, 'execution_updated');
        return out.result;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    const completedAt = new Date().toISOString();
    await this.repo.updateAgentExecution(execId, {
      status: 'failed',
      attempt: maxAttempts,
      completedAt,
      durationMs: Date.now() - startMs,
      outputSummary: 'Agent execution failed after retries.',
      errorMessage: lastError?.message ?? 'Unknown agent error',
    });
    this.emitUpdate(params.investigationId, 'execution_updated');
    throw lastError ?? new Error('Agent execution failed');
  }

  /**
   * Workflow A -> B -> C -> D for a newly submitted Found Item.
   * Note: Ownership verification (E/F) NEVER runs automatically before claimant interaction.
   */
  async startFoundItemInvestigation(
    foundReportId: string,
    options: { async?: boolean } = {},
  ): Promise<InvestigationRecord> {
    const foundReport = await this.repo.getFoundReportById(foundReportId);
    if (!foundReport) throw new Error(`Found report ${foundReportId} not found.`);

    const aiMode = this.config.geminiApiKey ? 'live_gemini' : 'demo_fallback';
    const invId = `inv_${crypto.randomUUID().slice(0, 12)}`;
    const initial = await this.repo.createInvestigation({
      id: invId,
      triggerReportId: foundReport.id,
      triggerReportType: 'found',
      status: options.async ? 'queued' : 'running',
      currentStage: options.async
        ? 'Report Received — Queuing Investigation Pipeline'
        : 'Visual Intelligence Analysis',
      aiMode,
      startedAt: new Date().toISOString(),
      completedAt: null,
      summary: `Investigation initiated for found report "${foundReport.title}".`,
      error: null,
    });
    this.emitUpdate(invId, 'investigation_updated');

    const runPipeline = async (): Promise<InvestigationRecord> => {
      try {
        if (options.async) {
          await new Promise((r) => setTimeout(r, 80));
          await this.repo.updateInvestigation(invId, {
            status: 'running',
            currentStage: 'Visual Intelligence Analysis',
          });
          this.emitUpdate(invId, 'investigation_updated');
        }
        await this.repo.updateFoundReport(foundReport.id, {
          status: 'investigating',
          updatedAt: new Date().toISOString(),
        });

      // Step 1: Agent A - Visual Intelligence Agent (with explicit fallback if live Gemini fails)
      let visualMeta;
      const foundVisualInput = async () => {
        let imageBuffer: Buffer | undefined;
        let mimeType: string | undefined;
        let cacheHit = false;

        if (foundReport.imageIds.length > 0) {
          const imgRec = await this.repo.getItemImageById(foundReport.imageIds[0]);
          if (imgRec) {
            const cached = await this.repo.findCompletedImageBySha256(imgRec.sha256);
            if (cached?.visualMetadata && cached.visualMetadata.analysisMode === aiMode) {
              cacheHit = true;
              await this.repo.updateItemImage(imgRec.id, { analysisStatus: 'completed' });
              return { imageBuffer, mimeType, cached: cached.visualMetadata, cacheHit };
            }
            const obj = await this.blobStore.getObject(imgRec.storageKey);
            if (obj) {
              imageBuffer = obj.buffer;
              mimeType = imgRec.mimeType;
            }
          }
        }
        return { imageBuffer, mimeType, cached: null, cacheHit };
      };

      try {
        visualMeta = await this.executeStep({
          investigationId: invId,
          agentName: 'VisualIntelligenceAgent',
          stepOrder: 1,
          maxAttempts: 3,
          inputSummary: `Found report ${foundReport.id} (${foundReport.imageIds.length} image(s))`,
          executionMode: aiMode,
          fn: async () => {
            const loaded = await foundVisualInput();
            if (loaded.cached) {
              return {
                result: loaded.cached,
                outputSummary: `Reused cached visual analysis (SHA-256 match): ${loaded.cached.primaryColor} ${loaded.cached.subtype} (confidence: ${loaded.cached.confidence}).`,
                structuredOutput: { cacheHit: true, ...loaded.cached },
                actualMode: loaded.cached.analysisMode,
              };
            }

            const metadata = await runVisualIntelligenceAgent(
              {
                imageBuffer: loaded.imageBuffer,
                mimeType: loaded.mimeType,
                reportContext: {
                  category: foundReport.category,
                  title: foundReport.title,
                  description: foundReport.description,
                  color: foundReport.color,
                  brand: foundReport.brand,
                  distinctiveMarks: foundReport.distinctiveMarks,
                },
              },
              this.config,
            );

            if (foundReport.imageIds.length > 0) {
              await this.repo.updateItemImage(foundReport.imageIds[0], {
                analysisStatus: 'completed',
              });
            }

            return {
              result: metadata,
              outputSummary: `Extracted ${metadata.primaryColor} ${metadata.subtype} (${metadata.material}, confidence: ${metadata.confidence}, mode: ${metadata.analysisMode}).`,
              structuredOutput: { cacheHit: false, ...metadata },
              actualMode: metadata.analysisMode,
            };
          },
        });
      } catch (liveErr) {
        const rawErrMsg = liveErr instanceof Error ? liveErr.message : String(liveErr);
        const safeErrMsg = this.config.geminiApiKey
          ? rawErrMsg.split(this.config.geminiApiKey).join('[REDACTED]')
          : rawErrMsg;

        await this.repo.updateInvestigation(invId, {
          aiMode: 'demo_fallback',
          currentStage: 'Visual Intelligence Fallback (Live Gemini Unavailable)',
        });
        this.emitUpdate(invId, 'investigation_updated');

        visualMeta = await this.executeStep({
          investigationId: invId,
          agentName: 'VisualIntelligenceAgent',
          stepOrder: 2,
          maxAttempts: 1,
          inputSummary: `Fallback for ${foundReport.id} after live Gemini failure`,
          executionMode: 'demo_fallback',
          fn: async () => {
            const loaded = await foundVisualInput();
            const metadata = await analyzeWithFallback(
              {
                imageBuffer: loaded.imageBuffer,
                mimeType: loaded.mimeType,
                reportContext: {
                  category: foundReport.category,
                  title: foundReport.title,
                  description: foundReport.description,
                  color: foundReport.color,
                  brand: foundReport.brand,
                  distinctiveMarks: foundReport.distinctiveMarks,
                },
              },
              `Live Gemini unavailable (${safeErrMsg.slice(0, 180)}): deterministic image-statistics fallback executed.`,
            );
            if (foundReport.imageIds.length > 0) {
              await this.repo.updateItemImage(foundReport.imageIds[0], {
                analysisStatus: 'completed',
              });
            }
            return {
              result: metadata,
              outputSummary: `Live Gemini unavailable; explicit demo_fallback extracted ${metadata.primaryColor} ${metadata.subtype}.`,
              structuredOutput: { fallbackFromLiveError: safeErrMsg.slice(0, 240), ...metadata },
              actualMode: 'demo_fallback',
            };
          },
        });
      }

      const updatedFound: FoundReportRecord =
        (await this.repo.updateFoundReport(foundReport.id, {
          visualMetadata: visualMeta,
          updatedAt: new Date().toISOString(),
        })) ?? { ...foundReport, visualMetadata: visualMeta };

      // Step 2: Agent B - Detective Matching Agent (Gemini-independent 9-dimension engine)
      await this.repo.updateInvestigation(invId, {
        currentStage: 'Detective Candidate Matching',
      });
      this.emitUpdate(invId, 'investigation_updated');

      let nextStepOrder = (await this.repo.listAgentExecutions(invId)).length + 1;
      const rankedMatches = await this.executeStep({
        investigationId: invId,
        agentName: 'DetectiveMatchingAgent',
        stepOrder: nextStepOrder++,
        inputSummary: `Comparing ${updatedFound.id} against open lost_reports using 9-dimension weighted engine`,
        executionMode: 'deterministic_engine',
        fn: async () => {
          const lostReports = await this.repo.listLostReports();
          const weights = await this.repo.getMatchingWeights();
          const matches = runDetectiveMatchingAgent({
            sourceType: 'found',
            lostReports,
            foundReports: [updatedFound],
            investigationId: invId,
            weights,
          });

          for (const m of matches) {
            await this.repo.upsertMatch(m);
          }

          const top = matches[0];
          const strongCandidates = matches.filter(
            (m) => m.overallScore >= MATCH_NOTIFICATION_THRESHOLD,
          );

          return {
            result: matches,
            outputSummary: top
              ? `Evaluated ${matches.length} lost reports. Top candidate ${top.lostReportId} scored ${top.overallScore}/100 (${top.confidenceBand} band); ${strongCandidates.length} candidate(s) crossed notification threshold (${MATCH_NOTIFICATION_THRESHOLD}).`
              : 'No open lost reports available for comparison.',
            structuredOutput: {
              candidatesEvaluated: matches.length,
              qualifiedMatches: strongCandidates.length,
              topMatchId: top?.id ?? null,
              topScore: top?.overallScore ?? 0,
              topBand: top?.confidenceBand ?? 'insufficient',
            },
          };
        },
      });

      // Step 3: Agent D - Notification Agent (notify potential claimants, never expose private traits)
      const qualified = rankedMatches.filter(
        (m) => m.overallScore >= MATCH_NOTIFICATION_THRESHOLD,
      );

      if (qualified.length > 0) {
        await this.repo.updateInvestigation(invId, {
          currentStage: 'Claimant Notification Dispatch',
        });
        this.emitUpdate(invId, 'investigation_updated');

        await this.executeStep({
          investigationId: invId,
          agentName: 'NotificationAgent',
          stepOrder: nextStepOrder++,
          inputSummary: `Dispatching sanitized match alerts for ${qualified.length} candidate match(es)`,
          executionMode: 'deterministic_engine',
          fn: async () => {
            let sentCount = 0;
            let dedupedCount = 0;

            for (const match of qualified.slice(0, 3)) {
              const lost = await this.repo.getLostReportById(match.lostReportId);
              if (!lost) continue;
              const { deduplicated } = await dispatchNotification(this.repo, {
                userId: lost.reporterId,
                type: 'match_found',
                title: `Potential match found for "${lost.title}"`,
                body: `TRACE Detective Matching Agent identified a found ${updatedFound.category} (${updatedFound.color}) near ${updatedFound.locationName} with composite match index ${match.overallScore}/100 (${match.confidenceBand}). Review evidence and initiate Ownership Verification to claim.`,
                relatedEntityType: 'match',
                relatedEntityId: match.id,
                dedupeKey: `match_found:${match.id}:${lost.reporterId}`,
              });
              if (deduplicated) dedupedCount += 1;
              else sentCount += 1;

              await this.repo.updateLostReport(lost.id, {
                status: 'matched',
                updatedAt: new Date().toISOString(),
              });
            }

            await this.repo.updateFoundReport(updatedFound.id, {
              status: 'matched',
              updatedAt: new Date().toISOString(),
            });

            return {
              result: { sentCount, dedupedCount },
              outputSummary: `Dispatched ${sentCount} claimant notification(s) (${dedupedCount} deduplicated). Awaiting claimant action to initiate Ownership Verification.`,
              structuredOutput: { sentCount, dedupedCount },
            };
          },
        });
      }

      const finalStatus =
        qualified.length > 0 ? 'awaiting_claimant_verification' : 'completed';
      const completed = await this.repo.updateInvestigation(invId, {
        status: finalStatus,
        currentStage:
          qualified.length > 0
            ? 'Awaiting Claimant Ownership Verification'
            : 'Completed (No Qualified Match)',
        completedAt: qualified.length > 0 ? null : new Date().toISOString(),
        summary:
          qualified.length > 0
            ? `Found item analysed and matched with ${qualified.length} qualified candidate(s). Claimant notified to initiate Ownership Verification.`
            : `Found item analysed. Evaluated ${rankedMatches.length} lost report(s); none crossed notification threshold (${MATCH_NOTIFICATION_THRESHOLD}).`,
      });
      this.emitUpdate(invId, 'investigation_updated');
      return completed!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed = await this.repo.updateInvestigation(invId, {
        status: 'failed',
        currentStage: 'Failed',
        completedAt: new Date().toISOString(),
        error: msg,
        summary: `Investigation halted due to error: ${msg}`,
      });
      this.emitUpdate(invId, 'investigation_updated');
      return failed!;
    }
    };

    const pipelinePromise = runPipeline().finally(() => {
      this.activePipelines.delete(invId);
    });
    this.activePipelines.set(invId, pipelinePromise);

    if (options.async) {
      return initial;
    }
    return pipelinePromise;
  }

  /**
   * Symmetric workflow when a Lost Item is submitted: checks existing open Found Reports.
   */
  async startLostItemInvestigation(
    lostReportId: string,
    options: { async?: boolean } = {},
  ): Promise<InvestigationRecord> {
    const lostReport = await this.repo.getLostReportById(lostReportId);
    if (!lostReport) throw new Error(`Lost report ${lostReportId} not found.`);

    const aiMode = this.config.geminiApiKey ? 'live_gemini' : 'demo_fallback';
    const invId = `inv_${crypto.randomUUID().slice(0, 12)}`;
    const initial = await this.repo.createInvestigation({
      id: invId,
      triggerReportId: lostReport.id,
      triggerReportType: 'lost',
      status: options.async ? 'queued' : 'running',
      currentStage: options.async
        ? 'Report Received — Queuing Investigation Pipeline'
        : 'Visual & Metadata Indexing',
      aiMode,
      startedAt: new Date().toISOString(),
      completedAt: null,
      summary: `Investigation initiated for lost report "${lostReport.title}".`,
      error: null,
    });
    this.emitUpdate(invId, 'investigation_updated');

    const runPipeline = async (): Promise<InvestigationRecord> => {
      try {
        if (options.async) {
          await new Promise((r) => setTimeout(r, 80));
          await this.repo.updateInvestigation(invId, {
            status: 'running',
            currentStage: 'Visual & Metadata Indexing',
          });
          this.emitUpdate(invId, 'investigation_updated');
        }
      let updatedLost = lostReport;
      if (lostReport.imageIds.length > 0) {
        let visualMeta;
        const loadLostVisualInput = async () => {
          const imgRec = await this.repo.getItemImageById(lostReport.imageIds[0]);
          const obj = imgRec ? await this.blobStore.getObject(imgRec.storageKey) : null;
          return { imgRec, obj };
        };
        try {
          visualMeta = await this.executeStep({
            investigationId: invId,
            agentName: 'VisualIntelligenceAgent',
            stepOrder: 1,
            inputSummary: `Lost report ${lostReport.id} reference photo`,
            executionMode: aiMode,
            fn: async () => {
              const { imgRec, obj } = await loadLostVisualInput();
              const metadata = await runVisualIntelligenceAgent(
                {
                  imageBuffer: obj?.buffer,
                  mimeType: imgRec?.mimeType,
                  reportContext: {
                    category: lostReport.category,
                    title: lostReport.title,
                    description: lostReport.publicDescription,
                    color: lostReport.color,
                    brand: lostReport.brand,
                    distinctiveMarks: lostReport.distinctivePublicSummary,
                  },
                },
                this.config,
              );
              if (imgRec) {
                await this.repo.updateItemImage(imgRec.id, { analysisStatus: 'completed' });
              }
              return {
                result: metadata,
                outputSummary: `Analysed reference photo: ${metadata.primaryColor} ${metadata.subtype} (${metadata.analysisMode}).`,
                structuredOutput: { ...metadata },
                actualMode: metadata.analysisMode,
              };
            },
          });
        } catch (liveErr) {
          const rawErrMsg = liveErr instanceof Error ? liveErr.message : String(liveErr);
          const safeErrMsg = this.config.geminiApiKey
            ? rawErrMsg.split(this.config.geminiApiKey).join('[REDACTED]')
            : rawErrMsg;
          await this.repo.updateInvestigation(invId, { aiMode: 'demo_fallback' });
          visualMeta = await this.executeStep({
            investigationId: invId,
            agentName: 'VisualIntelligenceAgent',
            stepOrder: 2,
            maxAttempts: 1,
            inputSummary: `Fallback for ${lostReport.id} after live Gemini failure`,
            executionMode: 'demo_fallback',
            fn: async () => {
              const { imgRec, obj } = await loadLostVisualInput();
              const metadata = await analyzeWithFallback(
                {
                  imageBuffer: obj?.buffer,
                  mimeType: imgRec?.mimeType,
                  reportContext: {
                    category: lostReport.category,
                    title: lostReport.title,
                    description: lostReport.publicDescription,
                    color: lostReport.color,
                    brand: lostReport.brand,
                    distinctiveMarks: lostReport.distinctivePublicSummary,
                  },
                },
                `Live Gemini unavailable (${safeErrMsg.slice(0, 180)}): deterministic fallback executed.`,
              );
              if (imgRec) {
                await this.repo.updateItemImage(imgRec.id, { analysisStatus: 'completed' });
              }
              return {
                result: metadata,
                outputSummary: `Live Gemini unavailable; explicit demo_fallback extracted ${metadata.primaryColor} ${metadata.subtype}.`,
                structuredOutput: { fallbackFromLiveError: safeErrMsg.slice(0, 240), ...metadata },
                actualMode: 'demo_fallback',
              };
            },
          });
        }
        updatedLost =
          (await this.repo.updateLostReport(lostReport.id, {
            visualMetadata: visualMeta,
            updatedAt: new Date().toISOString(),
          })) ?? { ...lostReport, visualMetadata: visualMeta };
      }

      let lostStepOrder = (await this.repo.listAgentExecutions(invId)).length + 1;
      const matches = await this.executeStep({
        investigationId: invId,
        agentName: 'DetectiveMatchingAgent',
        stepOrder: lostStepOrder++,
        inputSummary: `Searching open found_reports for lost report ${updatedLost.id}`,
        executionMode: 'deterministic_engine',
        fn: async () => {
          const foundReports = await this.repo.listFoundReports();
          const weights = await this.repo.getMatchingWeights();
          const ranked = runDetectiveMatchingAgent({
            sourceType: 'lost',
            lostReports: [updatedLost],
            foundReports,
            investigationId: invId,
            weights,
          });
          for (const m of ranked) {
            await this.repo.upsertMatch(m);
          }
          const qualified = ranked.filter((m) => m.overallScore >= MATCH_NOTIFICATION_THRESHOLD);
          return {
            result: ranked,
            outputSummary: `Evaluated ${ranked.length} found item(s); ${qualified.length} qualified candidate(s) identified.`,
            structuredOutput: {
              candidatesEvaluated: ranked.length,
              qualifiedMatches: qualified.length,
              topScore: ranked[0]?.overallScore ?? 0,
            },
          };
        },
      });

      const qualified = matches.filter((m) => m.overallScore >= MATCH_NOTIFICATION_THRESHOLD);
      if (qualified.length > 0) {
        await this.executeStep({
          investigationId: invId,
          agentName: 'NotificationAgent',
          stepOrder: lostStepOrder++,
          inputSummary: `Alerting claimant ${updatedLost.reporterId} of ${qualified.length} existing found item match(es)`,
          executionMode: 'deterministic_engine',
          fn: async () => {
            const top = qualified[0];
            await dispatchNotification(this.repo, {
              userId: updatedLost.reporterId,
              type: 'match_found',
              title: `Existing found item may match "${updatedLost.title}"`,
              body: `TRACE matched your lost report against an existing found report (composite score ${top.overallScore}/100). Review evidence to initiate Ownership Verification.`,
              relatedEntityType: 'match',
              relatedEntityId: top.id,
              dedupeKey: `match_found:${top.id}:${updatedLost.reporterId}`,
            });
            await this.repo.updateLostReport(updatedLost.id, {
              status: 'matched',
              updatedAt: new Date().toISOString(),
            });
            return {
              result: true,
              outputSummary: 'Dispatched match notification to claimant.',
              structuredOutput: { matchId: top.id },
            };
          },
        });
      }

      const finalStatus =
        qualified.length > 0 ? 'awaiting_claimant_verification' : 'completed';
      const inv = await this.repo.updateInvestigation(invId, {
        status: finalStatus,
        currentStage:
          qualified.length > 0
            ? 'Awaiting Claimant Ownership Verification'
            : 'Monitoring Future Found Reports',
        completedAt: qualified.length > 0 ? null : new Date().toISOString(),
        summary:
          qualified.length > 0
            ? `Matched against ${qualified.length} existing found report(s). Ready for claimant verification.`
            : 'Lost report indexed with protected private traits. Monitoring incoming found reports.',
      });
      this.emitUpdate(invId, 'investigation_updated');
      return inv!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed = await this.repo.updateInvestigation(invId, {
        status: 'failed',
        completedAt: new Date().toISOString(),
        error: msg,
        summary: `Lost report investigation failed: ${msg}`,
      });
      this.emitUpdate(invId, 'investigation_updated');
      return failed!;
    }
    };

    const pipelinePromise = runPipeline().finally(() => {
      this.activePipelines.delete(invId);
    });
    this.activePipelines.set(invId, pipelinePromise);

    if (options.async) {
      return initial;
    }
    return pipelinePromise;
  }

  /**
   * Step E -> F1: Claimant explicitly initiates Ownership Verification.
   */
  async initiateClaimantVerification(
    matchId: string,
    claimant: User,
  ): Promise<VerificationSessionRecord> {
    const match = await this.repo.getMatchById(matchId);
    if (!match) throw new Error('Match not found.');

    const lost = await this.repo.getLostReportById(match.lostReportId);
    const found = await this.repo.getFoundReportById(match.foundReportId);
    if (!lost || !found) throw new Error('Associated reports not found.');

    if (
      claimant.id !== lost.reporterId &&
      claimant.role !== 'moderator' &&
      claimant.role !== 'admin'
    ) {
      throw new Error('Unauthorized: only the lost-item reporter may initiate ownership verification for this match.');
    }

    const existing = await this.repo.getVerificationSessionByMatchId(match.id);
    if (existing) return existing;

    const existingExecs = await this.repo.listAgentExecutions(match.investigationId);
    const nextStep = existingExecs.length + 1;

    const session = await this.executeStep({
      investigationId: match.investigationId,
      agentName: 'OwnershipVerificationAgent',
      stepOrder: nextStep,
      inputSummary: `Claimant ${claimant.displayName} initiated verification for match ${match.id}`,
      executionMode: this.config.geminiApiKey ? 'live_gemini' : 'deterministic_engine',
      fn: async () => {
        const { questions, serverRubric } = await generateVerificationChallenge({
          matchId: match.id,
          lostReport: lost,
          foundReport: found,
          config: this.config,
        });

        const now = new Date().toISOString();
        const created = await this.repo.createVerificationSession({
          id: newSessionId(),
          matchId: match.id,
          lostReportId: lost.id,
          foundReportId: found.id,
          claimantId: lost.reporterId,
          status: 'pending',
          questions,
          serverRubric,
          answers: [],
          evaluation: null,
          attemptCount: 0,
          maxAttempts: 3,
          createdAt: now,
          updatedAt: now,
        });

        await this.repo.updateMatch(match.id, {
          status: 'verification_pending',
          updatedAt: now,
        });

        return {
          result: created,
          outputSummary: `Generated ${questions.length} leak-free ownership challenge question(s) from private traits.`,
          structuredOutput: {
            sessionId: created.id,
            questionCount: questions.length,
            traitCategories: questions.map((q) => q.traitCategory),
          },
        };
      },
    });

    await this.repo.createAuditLog({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      actorId: claimant.id,
      actorRole: claimant.role,
      action: 'verification_initiated',
      resourceType: 'verification_session',
      resourceId: session.id,
      metadata: { matchId: match.id },
      createdAt: new Date().toISOString(),
    });

    return session;
  }

  /**
   * Step F2 -> G: Claimant submits answers; Agent C evaluates against private rubric.
   */
  async submitVerificationAnswers(
    sessionId: string,
    claimant: User,
    rawAnswers: Array<{ questionId: string; answerText: string }>,
  ): Promise<{
    session: VerificationSessionRecord;
    recovery: RecoveryRecord | null;
    plaintextHandoverCode: string | null;
  }> {
    const session = await this.repo.getVerificationSessionById(sessionId);
    if (!session) throw new Error('Verification session not found.');

    if (
      claimant.id !== session.claimantId &&
      claimant.role !== 'moderator' &&
      claimant.role !== 'admin'
    ) {
      throw new Error('Unauthorized: cannot submit answers for another user verification session.');
    }

    if (session.status === 'passed') {
      const existingRec = await this.repo.getRecoveryByMatchId(session.matchId);
      return { session, recovery: existingRec, plaintextHandoverCode: null };
    }

    if (session.attemptCount >= session.maxAttempts) {
      throw new Error('Maximum verification attempts exceeded. Contact a moderator for manual review.');
    }

    const match = await this.repo.getMatchById(session.matchId);
    const lost = await this.repo.getLostReportById(session.lostReportId);
    const found = await this.repo.getFoundReportById(session.foundReportId);
    if (!match || !lost || !found) throw new Error('Related match or reports not found.');

    const now = new Date().toISOString();
    const stampedAnswers: VerificationAnswer[] = rawAnswers.map((a) => ({
      questionId: a.questionId,
      answerText: a.answerText,
      submittedAt: now,
    }));

    const existingExecs = await this.repo.listAgentExecutions(match.investigationId);
    let stepOrder = existingExecs.length + 1;

    const updatedSession = await this.executeStep({
      investigationId: match.investigationId,
      agentName: 'OwnershipVerificationAgent',
      stepOrder: stepOrder++,
      inputSummary: `Evaluating claimant answers (attempt ${session.attemptCount + 1}/${session.maxAttempts})`,
      executionMode: this.config.geminiApiKey ? 'live_gemini' : 'deterministic_engine',
      fn: async () => {
        const evaluation = await evaluateVerificationAnswers({
          session,
          answers: stampedAnswers,
          config: this.config,
        });

        const nextAttempt = session.attemptCount + 1;
        // If failed but attempts remain, keep status 'failed' only if exhausted or allow retry?
        // Per spec, outcome is 'passed' | 'failed' | 'manual_review'. If failed & attempts remain, user can retry via same session!
        const updated = await this.repo.updateVerificationSession(session.id, {
          answers: stampedAnswers,
          evaluation,
          status: evaluation.outcome,
          attemptCount: nextAttempt,
          updatedAt: new Date().toISOString(),
        });

        return {
          result: updated!,
          outputSummary: `Verification outcome: ${evaluation.outcome} (score ${evaluation.score}%).`,
          structuredOutput: {
            outcome: evaluation.outcome,
            score: evaluation.score,
            attempt: nextAttempt,
          },
          actualMode:
            evaluation.evaluationMode === 'live_gemini' ? 'live_gemini' : 'deterministic_engine',
        };
      },
    });

    let recovery: RecoveryRecord | null = null;
    let plaintextHandoverCode: string | null = null;

    if (updatedSession.status === 'passed') {
      const recoveryResult = await this.executeStep({
        investigationId: match.investigationId,
        agentName: 'RecoveryCoordinatorAgent',
        stepOrder: stepOrder++,
        inputSummary: `Verification passed for match ${match.id}; initiating safe handover`,
        executionMode: 'deterministic_engine',
        fn: async () => {
          const initiated = await initiateRecoveryWorkflow({
            repo: this.repo,
            match,
            verificationSession: updatedSession,
            lostReport: lost,
            foundReport: found,
          });
          return {
            result: initiated,
            outputSummary: `Recovery ${initiated.recovery.id} initiated at "${initiated.recovery.handoverLocation}" (pickup code hashed).`,
            structuredOutput: {
              recoveryId: initiated.recovery.id,
              handoverLocation: initiated.recovery.handoverLocation,
              status: initiated.recovery.status,
            },
          };
        },
      });
      recovery = recoveryResult.recovery;
      plaintextHandoverCode = recoveryResult.plaintextHandoverCode;

      await this.executeStep({
        investigationId: match.investigationId,
        agentName: 'NotificationAgent',
        stepOrder: stepOrder++,
        inputSummary: 'Notifying claimant and finder that ownership verification passed',
        executionMode: 'deterministic_engine',
        fn: async () => {
          await dispatchNotification(this.repo, {
            userId: lost.reporterId,
            type: 'recovery_update',
            title: `Ownership verified for "${lost.title}"`,
            body: `Your ownership verification passed. Recovery workflow is ready at ${recovery!.handoverLocation}.`,
            relatedEntityType: 'recovery',
            relatedEntityId: recovery!.id,
            dedupeKey: `recovery_ready:${recovery!.id}:claimant`,
          });
          await dispatchNotification(this.repo, {
            userId: found.finderId,
            type: 'recovery_update',
            title: `Verified claimant ready for handover: "${found.title}"`,
            body: `Ownership has been verified for the item you reported. Coordinate handover via Recovery & Handover.`,
            relatedEntityType: 'recovery',
            relatedEntityId: recovery!.id,
            dedupeKey: `recovery_ready:${recovery!.id}:finder`,
          });
          return {
            result: true,
            outputSummary: 'Notified claimant and finder for handover coordination.',
            structuredOutput: { recoveryId: recovery!.id },
          };
        },
      });

      await this.repo.updateInvestigation(match.investigationId, {
        status: 'awaiting_recovery',
        currentStage: 'Awaiting Dual Handover Confirmation',
      });
      this.emitUpdate(match.investigationId, 'investigation_updated');
    } else if (updatedSession.status === 'manual_review') {
      await this.executeStep({
        investigationId: match.investigationId,
        agentName: 'NotificationAgent',
        stepOrder: stepOrder++,
        inputSummary: 'Escalating ambiguous verification to Moderator queue',
        executionMode: 'deterministic_engine',
        fn: async () => {
          const users = await this.repo.listUsers();
          const mods = users.filter((u) => u.role === 'moderator' || u.role === 'admin');
          for (const mod of mods) {
            await dispatchNotification(this.repo, {
              userId: mod.id,
              type: 'moderator_alert',
              title: `Manual verification review needed (${lost.title})`,
              body: `Verification session ${updatedSession.id} scored ${updatedSession.evaluation?.score ?? 0}% and requires human review.`,
              relatedEntityType: 'verification',
              relatedEntityId: updatedSession.id,
              dedupeKey: `mod_review:${updatedSession.id}:${mod.id}:${updatedSession.attemptCount}`,
            });
          }
          return {
            result: true,
            outputSummary: `Escalated to ${mods.length} moderator(s) for manual review.`,
            structuredOutput: { moderatorCount: mods.length },
          };
        },
      });

      await this.repo.updateInvestigation(match.investigationId, {
        status: 'paused_manual_review',
        currentStage: 'Paused for Moderator Verification Review',
      });
      this.emitUpdate(match.investigationId, 'investigation_updated');
    } else {
      await dispatchNotification(this.repo, {
        userId: lost.reporterId,
        type: 'verification_result',
        title: `Verification unsuccessful for "${lost.title}"`,
        body: `Attempt ${updatedSession.attemptCount}/${updatedSession.maxAttempts} did not sufficiently match private item records.`,
        relatedEntityType: 'verification',
        relatedEntityId: updatedSession.id,
        dedupeKey: `ver_failed:${updatedSession.id}:${updatedSession.attemptCount}`,
      });
    }

    await this.repo.createAuditLog({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      actorId: claimant.id,
      actorRole: claimant.role,
      action: 'verification_submitted',
      resourceType: 'verification_session',
      resourceId: updatedSession.id,
      metadata: {
        outcome: updatedSession.status,
        attemptCount: updatedSession.attemptCount,
      },
      createdAt: new Date().toISOString(),
    });

    return { session: updatedSession, recovery, plaintextHandoverCode };
  }

  /**
   * Moderator decision for manual_review or failed sessions.
   */
  async moderatorResolveVerification(params: {
    sessionId: string;
    moderator: User;
    decision: 'passed' | 'failed';
    notes: string;
  }): Promise<{
    session: VerificationSessionRecord;
    recovery: RecoveryRecord | null;
    plaintextHandoverCode: string | null;
  }> {
    const session = await this.repo.getVerificationSessionById(params.sessionId);
    if (!session) throw new Error('Verification session not found.');

    const match = await this.repo.getMatchById(session.matchId);
    const lost = await this.repo.getLostReportById(session.lostReportId);
    const found = await this.repo.getFoundReportById(session.foundReportId);
    if (!match || !lost || !found) throw new Error('Related entities not found.');

    const now = new Date().toISOString();
    const updatedSession = await this.repo.updateVerificationSession(session.id, {
      status: params.decision,
      evaluation: {
        outcome: params.decision,
        score: session.evaluation?.score ?? (params.decision === 'passed' ? 100 : 0),
        summary: `Moderator (${params.moderator.displayName}) decision: ${params.decision}. ${params.notes}`,
        perQuestionResults: session.evaluation?.perQuestionResults ?? [],
        evaluationMode: session.evaluation?.evaluationMode ?? 'deterministic_rubric',
        reviewedBy: params.moderator.id,
        reviewedAt: now,
      },
      updatedAt: now,
    });

    let recovery: RecoveryRecord | null = null;
    let plaintextHandoverCode: string | null = null;
    if (params.decision === 'passed') {
      const initiated = await initiateRecoveryWorkflow({
        repo: this.repo,
        match,
        verificationSession: updatedSession!,
        lostReport: lost,
        foundReport: found,
      });
      recovery = initiated.recovery;
      plaintextHandoverCode = initiated.plaintextHandoverCode;

      await dispatchNotification(this.repo, {
        userId: lost.reporterId,
        type: 'recovery_update',
        title: `Moderator approved verification for "${lost.title}"`,
        body: `Your claim has been approved. Recovery initiated at ${recovery.handoverLocation}.`,
        relatedEntityType: 'recovery',
        relatedEntityId: recovery.id,
        dedupeKey: `mod_approve:${recovery.id}`,
      });

      await this.repo.updateInvestigation(match.investigationId, {
        status: 'awaiting_recovery',
        currentStage: 'Awaiting Dual Handover Confirmation',
      });
    } else {
      await this.repo.updateMatch(match.id, { status: 'rejected', updatedAt: now });
      await dispatchNotification(this.repo, {
        userId: lost.reporterId,
        type: 'verification_result',
        title: `Claim rejected after review for "${lost.title}"`,
        body: 'A moderator reviewed your verification session and could not confirm ownership.',
        relatedEntityType: 'verification',
        relatedEntityId: session.id,
        dedupeKey: `mod_reject:${session.id}`,
      });
    }

    await this.repo.createAuditLog({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      actorId: params.moderator.id,
      actorRole: params.moderator.role,
      action: `moderator_verification_${params.decision}`,
      resourceType: 'verification_session',
      resourceId: session.id,
      metadata: { notes: params.notes },
      createdAt: now,
    });

    this.emitUpdate(match.investigationId, 'investigation_updated');
    return { session: updatedSession!, recovery, plaintextHandoverCode };
  }

  async issueClaimantHandoverCode(
    recoveryId: string,
    actor: User,
  ): Promise<{ recovery: RecoveryRecord; handoverCode: string }> {
    const recovery = await this.repo.getRecoveryById(recoveryId);
    if (!recovery) throw new Error('Recovery record not found.');
    if (actor.id !== recovery.claimantId) {
      throw new Error('Unauthorized: only the verified claimant may generate a pickup code.');
    }

    const { recovery: updated, plaintextHandoverCode } = await issueFreshHandoverCode(
      this.repo,
      recovery,
    );

    await this.repo.createAuditLog({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'recovery_pickup_code_issued',
      resourceType: 'recovery',
      resourceId: updated.id,
      metadata: { issuedTo: 'claimant' },
      createdAt: new Date().toISOString(),
    });

    return { recovery: updated, handoverCode: plaintextHandoverCode };
  }

  async scheduleRecovery(params: {
    recoveryId: string;
    actor: User;
    handoverMethod: 'campus_desk' | 'safe_public_meetup' | 'courier';
    handoverLocation: string;
    scheduledFor: string;
    notes?: string;
  }): Promise<RecoveryRecord> {
    const recovery = await this.repo.getRecoveryById(params.recoveryId);
    if (!recovery) throw new Error('Recovery record not found.');
    if (
      params.actor.id !== recovery.claimantId &&
      params.actor.id !== recovery.finderId &&
      params.actor.role !== 'moderator' &&
      params.actor.role !== 'admin'
    ) {
      throw new Error('Unauthorized to schedule this recovery.');
    }

    return scheduleRecoveryHandover({
      repo: this.repo,
      recovery,
      handoverMethod: params.handoverMethod,
      handoverLocation: params.handoverLocation,
      scheduledFor: params.scheduledFor,
      notes: params.notes,
    });
  }

  async confirmHandover(params: {
    recoveryId: string;
    actor: User;
    handoverCode: string;
    notes?: string;
  }): Promise<RecoveryRecord> {
    const recovery = await this.repo.getRecoveryById(params.recoveryId);
    if (!recovery) throw new Error('Recovery record not found.');

    let actorRole: 'claimant' | 'finder' | 'moderator';
    if (params.actor.id === recovery.claimantId) {
      actorRole = 'claimant';
    } else if (params.actor.id === recovery.finderId) {
      actorRole = 'finder';
    } else if (params.actor.role === 'moderator' || params.actor.role === 'admin') {
      actorRole = 'moderator';
    } else {
      throw new Error('Unauthorized to confirm handover for this recovery.');
    }

    const updated = await confirmRecoveryHandover({
      repo: this.repo,
      recovery,
      actorId: params.actor.id,
      actorRole,
      handoverCode: params.handoverCode,
      notes: params.notes,
    });

    if (updated.status === 'recovered') {
      const match = await this.repo.getMatchById(updated.matchId);
      if (match) {
        await this.repo.updateInvestigation(match.investigationId, {
          status: 'completed',
          currentStage: 'Recovered & Handover Confirmed',
          completedAt: new Date().toISOString(),
          summary: 'Ownership verified and dual handover confirmed. Item marked recovered.',
        });
        this.emitUpdate(match.investigationId, 'investigation_updated');
      }

      await dispatchNotification(this.repo, {
        userId: updated.claimantId,
        type: 'recovery_update',
        title: 'Item recovery completed',
        body: 'Both parties confirmed handover. Your item case is now marked recovered.',
        relatedEntityType: 'recovery',
        relatedEntityId: updated.id,
        dedupeKey: `recovered:${updated.id}:claimant`,
      });
      await dispatchNotification(this.repo, {
        userId: updated.finderId,
        type: 'recovery_update',
        title: 'Handover complete — thank you!',
        body: 'Both parties confirmed handover. The found item has been successfully returned.',
        relatedEntityType: 'recovery',
        relatedEntityId: updated.id,
        dedupeKey: `recovered:${updated.id}:finder`,
      });
    }

    await this.repo.createAuditLog({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      actorId: params.actor.id,
      actorRole: params.actor.role,
      action: 'recovery_handover_confirmed',
      resourceType: 'recovery',
      resourceId: updated.id,
      metadata: {
        actorRole,
        status: updated.status,
      },
      createdAt: new Date().toISOString(),
    });

    return updated;
  }
}

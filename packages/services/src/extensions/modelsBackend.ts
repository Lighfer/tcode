import { ExtensionError, type ExtensionModel } from "@tcode/shared/extension-host";
import type { IModelSelectionService } from "#src/model-provider/providerFacadeServices.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";

export interface ModelsBackendDeps {
  modelSelection: Pick<IModelSelectionService, "getView"> | undefined;
  logger: Pick<ServiceLogger, "debug">;
}

export interface ModelsBackend {
  list(): Promise<ExtensionModel[]>;
}

export function createModelsBackend(deps: ModelsBackendDeps): ModelsBackend {
  return {
    async list() {
      if (!deps.modelSelection) {
        throw new ExtensionError("unavailable", "model selection is unavailable");
      }
      const view = await deps.modelSelection.getView();
      const models = view.providers.flatMap((provider) =>
        provider.models.map((model) => ({
          id: `${provider.providerId}/${model.modelId}`,
          providerId: provider.providerId,
          modelId: model.modelId,
          label: model.modelId,
          providerName: provider.providerName?.trim() || provider.providerId,
        })),
      );
      deps.logger.debug(undefined, `models.list returned ${models.length} models`);
      return models;
    },
  };
}

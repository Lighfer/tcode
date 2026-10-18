import { App, Collapse, Form, Input, Progress, Select } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import { Field } from "../../components/Field.js";
import { FileField } from "../../components/FileField.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { useUpload } from "../../hooks/useUpload.js";
import { formatBytes } from "../../lib/format.js";

interface PublishPluginDrawerProps {
  maxUploadBytes: number | undefined;
  /** 可选分类：内置常用分类加上已发布插件用到的分类。 */
  categories: readonly string[];
  onClose: () => void;
  onPublished: () => void;
}

/** 上传插件 ZIP：名称与版本由 Hub 从包内清单读取，校验通过后提供给客户端。 */
export function PublishPluginDrawer({
  maxUploadBytes,
  categories,
  onClose,
  onPublished,
}: PublishPluginDrawerProps) {
  const { message } = App.useApp();
  const upload = useUpload(maxUploadBytes);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("");
  const [archivePath, setArchivePath] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (!file) return;
    setProblem(null);
    const result = await upload.start(
      file,
      (onProgress) => api.publishPlugin(file, { archivePath, category }, onProgress),
      setProblem,
    );
    if (result) {
      message.success(`已发布 ${result.plugin.name} · ${result.plugin.version}`);
      onPublished();
    }
  };

  return (
    <FormDrawer
      open
      title="上传本地插件"
      submitText="发布插件"
      saving={upload.busy}
      error={problem}
      submitDisabled={!file}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <Form.Item
        label="插件压缩包"
        extra={
          maxUploadBytes
            ? `选择插件 ZIP 包，单个文件上限 ${formatBytes(maxUploadBytes)}；Hub 自动读取清单中的名称和版本。`
            : "选择插件 ZIP 包，Hub 自动读取清单中的名称和版本；上传上限由 Hub 校验。"
        }
      >
        <FileField
          file={file}
          accept=".zip,application/zip"
          label="插件 ZIP 包"
          disabled={upload.busy}
          onChange={setFile}
        />
      </Form.Item>
      <Field label="分类" extra="用于客户端市场展示；可沿用已有分类。">
        {(id) => (
          <Select
            id={id}
            allowClear
            value={category || undefined}
            placeholder="使用插件清单中的分类"
            options={categories.map((value) => ({ value, label: value }))}
            onChange={(next: string | undefined) => setCategory(next ?? "")}
          />
        )}
      </Field>
      <Collapse
        ghost
        size="small"
        items={[
          {
            key: "archive",
            label: "高级包结构",
            children: (
              <Field
                label="压缩包内插件目录"
                extra="普通插件包留空自动识别。仅当一个 ZIP 内含多个插件时，填写清单所在的目录。"
              >
                {(id) => (
                  <Input
                    id={id}
                    className="mono"
                    value={archivePath}
                    placeholder="例如 repo/plugins/my-plugin"
                    onChange={(event) => setArchivePath(event.target.value)}
                  />
                )}
              </Field>
            ),
          },
        ]}
      />
      {upload.busy ? (
        <Progress percent={Math.round(upload.progress * 100)} aria-label="上传进度" />
      ) : null}
    </FormDrawer>
  );
}

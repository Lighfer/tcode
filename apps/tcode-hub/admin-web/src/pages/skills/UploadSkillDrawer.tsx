import { App, Form, Progress } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import { FileField } from "../../components/FileField.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { useUpload } from "../../hooks/useUpload.js";
import { formatBytes } from "../../lib/format.js";

interface UploadSkillDrawerProps {
  maxUploadBytes: number | undefined;
  onClose: () => void;
  onUploaded: () => void;
}

/** 上传准备好的 .tcode-skill 离线包；校验通过后进入“待发布版本”。 */
export function UploadSkillDrawer({ maxUploadBytes, onClose, onUploaded }: UploadSkillDrawerProps) {
  const { message } = App.useApp();
  const upload = useUpload(maxUploadBytes);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (!file) return;
    setProblem(null);
    const result = await upload.start(
      file,
      (onProgress) => api.uploadSkill(file, onProgress),
      setProblem,
    );
    if (result !== undefined) {
      message.success("离线包已上传，已加入待发布版本");
      onUploaded();
    }
  };

  return (
    <FormDrawer
      open
      title="上传技能离线包"
      submitText="上传离线包"
      saving={upload.busy}
      error={problem}
      submitDisabled={!file}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <Form.Item
        label="技能离线包"
        extra={`上传准备好的 .tcode-skill 包，包含原始技能、固定版本和完整依赖；npm / Python 依赖应在准备时通过内网仓库获取。${
          maxUploadBytes ? `单个文件上限 ${formatBytes(maxUploadBytes)}。` : ""
        }`}
      >
        <FileField
          file={file}
          accept=".tcode-skill"
          label="技能离线包"
          disabled={upload.busy}
          onChange={setFile}
        />
      </Form.Item>
      {upload.busy ? (
        <Progress percent={Math.round(upload.progress * 100)} aria-label="上传进度" />
      ) : null}
    </FormDrawer>
  );
}

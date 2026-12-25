#!/usr/bin/env python3
"""TCode 文档插件统一的本地 LibreOffice 调用边界。"""
from __future__ import annotations

import argparse
import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
from typing import Mapping, Optional, Sequence

INSTALLATION_GUIDANCE = (
    "未找到可运行的本地 LibreOffice。请先运行插件 scripts/check-offline-env.mjs 检查本地能力，"
    "并通过离线介质或管理员提供的内网资源准备；不要在运行时自动下载或安装依赖。"
)
PROFILE_TEMPLATE = Path(__file__).resolve().parent / "libreoffice-profile"
RECALC_MACRO = (
    "vnd.sun.star.script:Standard.TCode.RecalculateAndSave?language=Basic&location=application"
)


class LibreOfficeUnavailable(RuntimeError):
    code = "not-ready"
    exit_code = 69


class LibreOfficeInvocationError(RuntimeError):
    code = "execution-failed"
    exit_code = 70

    def __init__(self, message, *, exit_code=70):
        super().__init__(message)
        self.exit_code = exit_code


@dataclass(frozen=True)
class InvocationResult:
    source: str
    version: str
    executable: str
    stdout: str
    stderr: str
    notice: str = ""


async def _settle(task):
    cancelled = False
    while not task.done():
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            cancelled = True
    return task.result(), cancelled


def _copy_profile(env):
    root = Path(
        tempfile.mkdtemp(
            prefix="tcode-libreoffice-", dir=env.get("TMPDIR") or env.get("TEMP")
        )
    )
    try:
        shutil.copytree(PROFILE_TEMPLATE, root / "profile")
        return root / "profile"
    except BaseException:
        shutil.rmtree(root)
        raise


@asynccontextmanager
async def _private_profile(env: Mapping[str, str]):
    creation = asyncio.create_task(asyncio.to_thread(_copy_profile, env))
    try:
        profile = await asyncio.shield(creation)
        yield profile
    finally:
        profile, cancelled_creation = await _settle(creation)
        _unused, cancelled_cleanup = await _settle(
            asyncio.create_task(asyncio.to_thread(shutil.rmtree, profile.parent))
        )
        if cancelled_creation or cancelled_cleanup:
            raise asyncio.CancelledError()


@asynccontextmanager
async def conversion_directory(parent: Path):
    creation = asyncio.create_task(
        asyncio.to_thread(tempfile.mkdtemp, prefix=".office-convert-", dir=parent)
    )
    try:
        yield Path(await asyncio.shield(creation))
    finally:
        directory, cancelled_creation = await _settle(creation)
        _unused, cancelled_cleanup = await _settle(
            asyncio.create_task(asyncio.to_thread(shutil.rmtree, directory))
        )
        if cancelled_creation or cancelled_cleanup:
            raise asyncio.CancelledError()


async def _system_candidates(env: Mapping[str, str]):
    names = (
        ("soffice.com", "soffice", "libreoffice")
        if sys.platform == "win32"
        else ("soffice", "libreoffice")
    )
    candidates = []
    for name in names:
        found = await asyncio.to_thread(shutil.which, name, path=env.get("PATH", ""))
        if found:
            candidates.append(Path(found))
    home = Path(env.get("HOME") or env.get("USERPROFILE") or str(Path.home()))
    if sys.platform == "darwin":
        candidates.extend(
            [
                Path("/Applications/LibreOffice.app/Contents/MacOS/soffice"),
                home / "Applications/LibreOffice.app/Contents/MacOS/soffice",
            ]
        )
    elif sys.platform == "win32":
        for base in (
            env.get("PROGRAMFILES") or env.get("ProgramFiles") or "C:/Program Files",
            env.get("PROGRAMFILES(X86)")
            or env.get("ProgramFiles(x86)")
            or "C:/Program Files (x86)",
        ):
            candidates.append(Path(base) / "LibreOffice/program/soffice.com")
    elif sys.platform == "linux":
        candidates.extend(
            Path(value)
            for value in (
                "/usr/bin/soffice",
                "/usr/local/bin/soffice",
                "/usr/lib/libreoffice/program/soffice",
                "/snap/bin/libreoffice.soffice",
                "/var/lib/flatpak/exports/bin/org.libreoffice.LibreOffice",
            )
        )
        candidates.extend(
            await asyncio.to_thread(
                lambda: sorted(Path("/opt").glob("libreoffice*/program/soffice"))
            )
        )
    return list(dict.fromkeys(candidates))


async def _stop_process(process):
    if os.name == "nt":
        if process.returncode is None:
            stopper = await asyncio.create_subprocess_exec(
                "taskkill",
                "/PID",
                str(process.pid),
                "/T",
                "/F",
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL,
            )
            await stopper.wait()
        await process.wait()
        return
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    await process.communicate()


async def _execute(
    executable: Path,
    arguments: Sequence[str],
    profile: Path,
    env: Mapping[str, str],
    timeout: float,
):
    process_env = dict(env)
    process_env["PYTHONDONTWRITEBYTECODE"] = "1"
    if sys.platform == "darwin":
        program = await asyncio.to_thread(executable.resolve)
        native_plugin = program.parent.parent / "Frameworks/libvclplug_osxlo.dylib"
        if await asyncio.to_thread(native_plugin.is_file):
            process_env.setdefault("SAL_USE_VCLPLUGIN", "osx")
    args = [str(executable), "-env:UserInstallation=" + profile.as_uri()]
    creation = asyncio.create_task(
        asyncio.create_subprocess_exec(
            *args,
            "--headless",
            "--norestore",
            *arguments,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=process_env,
            start_new_session=os.name != "nt",
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    )
    process = None
    try:
        try:
            process = await asyncio.shield(creation)
        except OSError as error:
            raise LibreOfficeInvocationError(
                "LibreOffice could not start: " + str(error)
            ) from error
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout)
    except (asyncio.TimeoutError, asyncio.CancelledError) as error:
        if process is None:
            process, _cancelled = await _settle(creation)
        cleanup = asyncio.create_task(_stop_process(process))
        _unused, cancelled_cleanup = await _settle(cleanup)
        if cancelled_cleanup:
            raise asyncio.CancelledError()
        if isinstance(error, asyncio.TimeoutError):
            raise LibreOfficeInvocationError(
                "LibreOffice timed out; the document was not validated.", exit_code=124
            ) from error
        raise
    return process.returncode, stdout.decode(errors="replace"), stderr.decode(errors="replace")


async def _find_system(
    profile: Path,
    env: Mapping[str, str],
    candidates: Optional[Sequence[Path]],
    timeout: float,
):
    failure = None
    for candidate in candidates if candidates is not None else await _system_candidates(env):
        try:
            executable = await asyncio.to_thread(Path(candidate).absolute)
            resolved = await asyncio.to_thread(executable.resolve, strict=True)
            if not await asyncio.to_thread(resolved.is_file):
                continue
        except OSError:
            continue
        try:
            code, stdout, stderr = await _execute(
                executable, ["--version"], profile, env, min(timeout, 10)
            )
        except (OSError, LibreOfficeInvocationError) as error:
            failure = failure or f"{executable}: {error}"
            continue
        if code == 0:
            reported = re.match(r"^LibreOffice(?:Dev)?\s+(\S+)", stdout.strip())
            return (executable, reported.group(1) if reported else "unknown"), None
        failure = failure or f"{executable} --version exited with {code}" + (
            f": {stderr.strip()[:500]}" if stderr.strip() else ""
        )
    return None, failure


async def _prepare_recalculation(profile: Path, filename: Path):
    source = await asyncio.to_thread(filename.resolve, strict=True)
    if not await asyncio.to_thread(source.is_file):
        raise LibreOfficeInvocationError("重算输入不是文件")
    receipt = profile / "recalculation-result.txt"
    macro = profile / "user/basic/Standard/TCode.xba"
    text = await asyncio.to_thread(macro.read_text, encoding="utf-8")
    text = text.replace("__TCODE_INPUT_URI__", source.as_uri()).replace(
        "__TCODE_RECEIPT_URI__", receipt.as_uri()
    )
    await asyncio.to_thread(macro.write_text, text, encoding="utf-8")
    return receipt


async def _invoke_program(
    executable,
    arguments,
    *,
    version,
    env,
    timeout,
    recalculate,
    temporary_outputs=(),
):
    async with _private_profile(env) as profile:
        for output in temporary_outputs:
            _unused, cancelled = await _settle(
                asyncio.create_task(asyncio.to_thread(output.unlink, missing_ok=True))
            )
            if cancelled:
                raise asyncio.CancelledError()
        receipt = (
            await _prepare_recalculation(profile, Path(recalculate))
            if recalculate is not None
            else None
        )
        invocation_args = ["--nodefault", RECALC_MACRO] if receipt is not None else arguments
        code, stdout, stderr = await _execute(executable, invocation_args, profile, env, timeout)
        if code:
            raise LibreOfficeInvocationError(f"LibreOffice exited with {code}.\n" + stderr)
        if receipt is not None:
            try:
                outcome = (
                    await asyncio.to_thread(receipt.read_text, encoding="utf-8-sig")
                ).strip()
            except FileNotFoundError as error:
                raise LibreOfficeInvocationError(
                    "Missing recalculation receipt; the workbook was not validated."
                ) from error
            if outcome != "ok":
                raise LibreOfficeInvocationError("Failed recalculation receipt: " + outcome)
        return InvocationResult("system", version, str(executable), stdout, stderr)


async def run_libreoffice(
    arguments: Sequence[str],
    *,
    timeout: float = 120,
    environment: Optional[Mapping[str, str]] = None,
    candidate_paths: Optional[Sequence[Path]] = None,
    recalculate: Optional[Path] = None,
    temporary_outputs: Sequence[Path] = (),
) -> InvocationResult:
    env = dict(os.environ if environment is None else environment)
    if (
        not isinstance(timeout, (int, float))
        or not math.isfinite(timeout)
        or timeout <= 0
    ):
        raise LibreOfficeInvocationError("timeout 必须是大于零的有限秒数")
    if any(
        argument.lower().startswith(("-env:userinstallation=", "-env:brand_base_dir="))
        for argument in arguments
    ):
        raise LibreOfficeInvocationError("调用参数不能覆盖独立配置或私有字体目录")
    if recalculate is not None and not await asyncio.to_thread(Path(recalculate).is_file):
        raise LibreOfficeInvocationError(f"重算输入不是文件：{recalculate}")
    outputs = tuple(Path(output) for output in temporary_outputs)
    async with _private_profile(env) as profile:
        system, system_failure = await _find_system(profile, env, candidate_paths, timeout)
    if system is None:
        if system_failure is not None:
            raise LibreOfficeInvocationError(
                "本地 LibreOffice 无法运行：" + system_failure + "\n" + INSTALLATION_GUIDANCE
            )
        raise LibreOfficeUnavailable(INSTALLATION_GUIDANCE)
    executable, version = system
    try:
        return await _invoke_program(
            executable,
            arguments,
            version=version,
            env=env,
            timeout=timeout,
            recalculate=recalculate,
            temporary_outputs=outputs,
        )
    except (LibreOfficeInvocationError, OSError, ValueError) as error:
        raise LibreOfficeInvocationError(
            str(error), exit_code=getattr(error, "exit_code", 70)
        ) from error


async def _with_cli_signals(operation, terminate):
    task = asyncio.current_task()
    loop = asyncio.get_running_loop()
    if os.name != "nt":
        loop.add_signal_handler(signal.SIGTERM, terminate, task)
    try:
        return await operation
    finally:
        if os.name != "nt":
            loop.remove_signal_handler(signal.SIGTERM)


def run_cli_operation(operation):
    termination_requested = False

    def terminate(task):
        nonlocal termination_requested
        termination_requested = True
        task.cancel()

    try:
        return asyncio.run(_with_cli_signals(operation, terminate))
    except asyncio.CancelledError as error:
        if termination_requested:
            raise asyncio.CancelledError("SIGTERM") from error
        raise


async def _run_cli(options):
    arguments = options.arguments if options.command == "run" else ["--version"]
    if arguments and arguments[0] == "--":
        arguments = arguments[1:]
    result = await run_libreoffice(
        arguments,
        timeout=options.timeout,
        recalculate=options.file if options.command == "recalc" else None,
    )
    if result.stderr:
        print(result.stderr, file=sys.stderr, end="" if result.stderr.endswith("\n") else "\n")
    if options.command == "check":
        print(
            json.dumps(
                {
                    "status": "ready",
                    "source": result.source,
                    "version": result.version,
                    "executable": result.executable,
                },
                ensure_ascii=False,
            )
        )
    elif result.stdout:
        print(result.stdout, end="" if result.stdout.endswith("\n") else "\n")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Run document operations with an isolated LibreOffice profile."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("check", "run", "recalc"):
        command = commands.add_parser(name)
        command.add_argument("--timeout", type=float, default=120)
        if name == "run":
            command.add_argument("arguments", nargs=argparse.REMAINDER)
        if name == "recalc":
            command.add_argument("file", type=Path)
    options = parser.parse_args(argv)
    try:
        return run_cli_operation(_run_cli(options))
    except (LibreOfficeUnavailable, LibreOfficeInvocationError) as error:
        print(str(error), file=sys.stderr)
        return error.exit_code
    except (OSError, ValueError) as error:
        print("LibreOffice invocation failed: " + str(error), file=sys.stderr)
        return 70
    except asyncio.CancelledError as error:
        return 143 if error.args == ("SIGTERM",) else 130
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())

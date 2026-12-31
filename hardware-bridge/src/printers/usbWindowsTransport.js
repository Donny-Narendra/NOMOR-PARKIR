'use strict';

const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const LIST_PRINTERS_PS =
  "$ErrorActionPreference = 'Stop'; $printers = @(Get-Printer | ForEach-Object { [PSCustomObject]@{ Name = [string]$_.Name; PortName = [string]$_.PortName; DriverName = [string]$_.DriverName; PrinterStatus = [string]$_.PrinterStatus } }); if ($printers.Count -eq 0) { '[]' } else { $printers | ConvertTo-Json -Compress }";

const RAW_PRINT_PS = `
$ErrorActionPreference = 'Stop'

$printerName = $env:NP_PRINTER_NAME
$rawFilePath = $env:NP_RAW_FILE

if ([string]::IsNullOrWhiteSpace($printerName)) {
  throw 'NP_PRINTER_NAME kosong.'
}
if ([string]::IsNullOrWhiteSpace($rawFilePath) -or -not (Test-Path -LiteralPath $rawFilePath)) {
  throw 'File sementara raw ESC/POS tidak ditemukan.'
}

$source = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public class RawPrinterHelper
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public class DOCINFOW
    {
        [MarshalAs(UnmanagedType.LPWStr)]
        public string pDocName;
        [MarshalAs(UnmanagedType.LPWStr)]
        public string pOutputFile;
        [MarshalAs(UnmanagedType.LPWStr)]
        public string pDataType;
    }

    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPWStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOW di);

    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

    public static void SendFileToPrinter(string szPrinterName, string szFileName)
    {
        byte[] bytes = File.ReadAllBytes(szFileName);
        if (bytes.Length == 0)
        {
            throw new InvalidOperationException("Buffer raw ESC/POS kosong.");
        }

        IntPtr hPrinter = IntPtr.Zero;
        DOCINFOW di = new DOCINFOW
        {
            pDocName = "NOMOR-PARKIR RAW ESC/POS",
            pDataType = "RAW"
        };

        bool docStarted = false;
        bool pageStarted = false;
        IntPtr pUnmanagedBytes = IntPtr.Zero;

        try
        {
            if (!OpenPrinter(szPrinterName, out hPrinter, IntPtr.Zero))
            {
                int err = Marshal.GetLastWin32Error();
                throw new InvalidOperationException("OpenPrinter gagal untuk '" + szPrinterName + "' (Win32 error " + err + ").");
            }

            if (!StartDocPrinter(hPrinter, 1, di))
            {
                int err = Marshal.GetLastWin32Error();
                throw new InvalidOperationException("StartDocPrinter gagal untuk '" + szPrinterName + "' (Win32 error " + err + ").");
            }
            docStarted = true;

            if (!StartPagePrinter(hPrinter))
            {
                int err = Marshal.GetLastWin32Error();
                throw new InvalidOperationException("StartPagePrinter gagal untuk '" + szPrinterName + "' (Win32 error " + err + ").");
            }
            pageStarted = true;

            pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
            Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);

            int dwWritten = 0;
            bool writeOk = WritePrinter(hPrinter, pUnmanagedBytes, bytes.Length, out dwWritten);
            if (!writeOk || dwWritten != bytes.Length)
            {
                int err = Marshal.GetLastWin32Error();
                throw new InvalidOperationException("WritePrinter gagal untuk '" + szPrinterName + "' (tertulis " + dwWritten + "/" + bytes.Length + " byte, Win32 error " + err + ").");
            }
        }
        finally
        {
            if (pUnmanagedBytes != IntPtr.Zero)
            {
                Marshal.FreeCoTaskMem(pUnmanagedBytes);
            }
            if (pageStarted && hPrinter != IntPtr.Zero)
            {
                EndPagePrinter(hPrinter);
            }
            if (docStarted && hPrinter != IntPtr.Zero)
            {
                EndDocPrinter(hPrinter);
            }
            if (hPrinter != IntPtr.Zero)
            {
                ClosePrinter(hPrinter);
            }
        }
    }
}
"@

if (-not ("RawPrinterHelper" -as [type])) {
  Add-Type -TypeDefinition $source -Language CSharp
}

[RawPrinterHelper]::SendFileToPrinter($printerName, $rawFilePath)
`;

/**
 * Runs powershell.exe safely with execFile (no shell interpolation).
 * @param {string} command
 * @param {{ timeoutMs: number, env?: NodeJS.ProcessEnv }} options
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
function runPowerShell(command, { timeoutMs, env }) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
        env: env || process.env,
      },
      (err, stdout, stderr) => {
        if (err) {
          const stderrText = String(stderr || '').trim();
          const detail = stderrText || err.message;
          const wrapped = new Error(detail);
          wrapped.code = err.code;
          wrapped.killed = err.killed;
          reject(wrapped);
          return;
        }
        resolve({
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      }
    );
  });
}

/**
 * Lists installed Windows printers via PowerShell Get-Printer as structured JSON objects.
 * Returns [] cleanly on non-Windows platforms.
 *
 * @param {number} [timeoutMs=5000]
 * @returns {Promise<Array<{ Name: string, PortName: string, DriverName: string, PrinterStatus: string }>>}
 */
async function listWindowsPrinters(timeoutMs = 5000) {
  if (process.platform !== 'win32') {
    return [];
  }

  const parsedTimeout = Number(timeoutMs);
  const effectiveTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.round(parsedTimeout) : 5000;

  let stdout;
  try {
    const result = await runPowerShell(LIST_PRINTERS_PS, { timeoutMs: effectiveTimeoutMs });
    stdout = result.stdout;
  } catch (err) {
    throw new Error(`Gagal membaca daftar printer Windows: ${err.message}`);
  }

  const trimmed = stdout.trim();
  if (!trimmed) {
    return [];
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`Output daftar printer Windows tidak valid JSON: ${err.message}`);
  }

  const items = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
  return items.map((item) => ({
    Name: String(item.Name || ''),
    PortName: String(item.PortName || ''),
    DriverName: String(item.DriverName || ''),
    PrinterStatus: String(item.PrinterStatus || ''),
  }));
}

/**
 * Sends raw ESC/POS bytes directly to a Windows printer spooler (winspool.drv RAW datatype)
 * without requiring Zadig/WinUSB or native node-gyp compilation.
 *
 * @param {{ printerName: string, buffer: Buffer, timeoutMs?: number }} options
 * @returns {Promise<{ ok: true, bytesSent: number, printerName: string }>}
 */
async function sendRawToWindowsPrinter({ printerName, buffer, timeoutMs = 5000 } = {}) {
  const trimmedPrinterName = typeof printerName === 'string' ? printerName.trim() : '';
  if (!trimmedPrinterName) {
    throw new Error(
      'Nama Printer USB Windows belum dipilih (usbPrinterName kosong). Pilih printer di Panel Uji Meja atau config.json.'
    );
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Buffer ESC/POS tidak valid atau kosong.');
  }

  if (process.platform !== 'win32') {
    throw new Error(
      'Transport Printer USB Windows (winspool.drv) hanya didukung pada sistem operasi Windows.'
    );
  }

  const parsedTimeout = Number(timeoutMs);
  const effectiveTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.round(parsedTimeout) : 5000;

  const tmpFile = path.join(os.tmpdir(), `nomor-parkir-raw-${crypto.randomUUID()}.bin`);

  try {
    await fs.writeFile(tmpFile, buffer);

    await runPowerShell(RAW_PRINT_PS, {
      timeoutMs: effectiveTimeoutMs,
      env: {
        ...process.env,
        NP_PRINTER_NAME: trimmedPrinterName,
        NP_RAW_FILE: tmpFile,
      },
    });

    return {
      ok: true,
      bytesSent: buffer.length,
      printerName: trimmedPrinterName,
    };
  } catch (err) {
    throw new Error(
      `Gagal mencetak RAW ESC/POS ke printer Windows "${trimmedPrinterName}": ${err.message}`
    );
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}

module.exports = {
  sendRawToWindowsPrinter,
  listWindowsPrinters,
};

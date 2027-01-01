// What well-known programs and commands do, in plain words. Used to explain each part of a pasted command.
// {to} is replaced by "from" and the web addresses in that part.
export const PROGRAMS = {
  // download
  'curl wget iwr invoke-webrequest irm invoke-restmethod aria2c': 'Gets something{to}.',
  'start-bitstransfer bitsadmin': 'Downloads a file in the background{to}.',
  'certutil': 'A Windows tool for certificates. It can also download and decode files{to}.',
  'git': 'Works with a code project{to}.', 'gh': 'Works with GitHub.', 'ftp sftp scp rsync robocopy xcopy': 'Copies files, also to or from another computer{to}.',
  // run other code
  'iex invoke-expression': 'Runs whatever text it is given as a command.',
  'powershell pwsh': 'Starts PowerShell, which can control most of Windows.', 'cmd': 'Starts the Windows command prompt.',
  'bash sh zsh dash fish ksh': 'Starts a shell, which runs the commands it is given.',
  'eval exec': 'Runs text as a command.', 'source .': 'Runs a script in this window.',
  'mshta': 'Runs a web page as a program with full access to your PC{to}. Almost nothing uses it today except malware.',
  'wscript cscript': 'Runs a script file on Windows{to}.', 'rundll32': 'Runs code from inside a DLL file{to}.', 'regsvr32': 'Loads a DLL file into Windows{to}.',
  'msiexec': 'Installs a Windows program from an .msi file{to}.', 'osascript': 'Runs an AppleScript, which can control a Mac and show windows.',
  'conhost': 'Starts another program in a console window.', 'forfiles pcalua': 'A Windows tool that can start other programs.',
  'python python3 py': 'Runs Python code.', 'node deno bun': 'Runs JavaScript code{to}.', 'perl ruby php lua': 'Runs a script.', 'java': 'Runs a Java program.',
  'start start-process saps open xdg-open explorer invoke-item ii': 'Opens a program, file or web page{to}.', 'invoke-command icm wmic invoke-cimmethod': 'Runs a command through a Windows management tool.',
  'nohup setsid disown': 'Keeps a program running after this window closes.', 'env xargs time nice': 'Runs another command with some settings.',
  'sudo doas': 'Runs the next command with full control of the computer. It asks for your password.', 'runas gsudo': 'Runs a program as another user, often the administrator.', 'su': 'Switches to another user.',
  // install
  'winget choco scoop': 'Installs or updates Windows programs.', 'apt apt-get dnf yum pacman zypper apk snap flatpak dpkg rpm yay': 'Installs or updates Linux programs.', 'brew port': 'Installs or updates Mac programs.',
  'npm pnpm yarn': 'Installs or runs JavaScript packages. A package can run code while it installs.', 'npx bunx uvx pipx': 'Downloads a package and runs it at once.',
  'pip pip3 uv conda mamba poetry': 'Installs Python packages. A package can run code while it installs.', 'cargo rustup go gem composer dotnet nvm fnm volta sdk nuget install-module': 'Installs or builds developer tools.',
  'docker podman docker-compose': 'Runs programs in containers.', 'kubectl helm terraform': 'Controls servers.', 'make cmake ninja configure ./configure': 'Builds a program from its source code.', 'dism sfc chkdsk': 'Checks or repairs Windows or a disk.',
  'add-appxpackage add-apt-repository apt-key': 'Adds an app or a new place to install programs from.',
  // files
  'cd set-location pushd popd chdir': 'Goes to another folder.', 'ls dir tree get-childitem gci': 'Lists files.', 'cat type get-content gc more less head tail': 'Reads a file.',
  'echo printf write-host write-output write-error': 'Shows or passes on some text.', 'tee set-content out-file add-content': 'Writes text into a file.', 'mkdir md new-item ni touch': 'Makes a file or folder.',
  'cp copy copy-item cpi install': 'Copies files.', 'mv move move-item ren rename rename-item': 'Moves or renames files.', 'rm del erase rmdir rd remove-item ri unlink shred': 'Deletes files for good. They do not go to the Recycle Bin.',
  'tar unzip expand-archive gunzip gzip 7z 7za unrar xz bzip2 expand': 'Opens or makes an archive, like a ZIP.', 'chmod icacls takeown chown attrib': 'Changes who can use or run a file.', 'ln mklink': 'Makes a shortcut to a file.',
  'find where which get-command command grep findstr select-string sls awk sed cut tr sort uniq wc jq': 'Searches or changes text or files.', 'nano vim vi notepad code': 'Opens a file to edit.', 'dd': 'Copies raw data to a file or a whole disk.',
  'mkfs format mkfs.ext4 fdisk diskpart parted clear-disk format-volume initialize-disk': 'Changes or erases a whole disk.', 'mount umount': 'Connects or disconnects a disk.', 'openssl gpg': 'Works with encryption keys or encrypted data.',
  'base64 xxd': 'Turns coded text into normal text or back.', 'clip set-clipboard get-clipboard pbcopy pbpaste xclip': 'Reads or changes what you copied.',
  // system
  'reg set-itemproperty new-itemproperty sp get-itemproperty remove-itemproperty regedit': 'Reads or changes Windows settings in the registry.', 'schtasks register-scheduledtask new-scheduledtask crontab at launchctl': 'Sets a program to run by itself later.',
  'sc systemctl service net start-service stop-service set-service get-service': 'Controls background services, users or shared folders.', 'taskkill stop-process kill pkill killall spps': 'Closes a program that is running.', 'tasklist get-process ps top': 'Lists the programs that are running.',
  'set-executionpolicy': 'Changes which PowerShell scripts are allowed to run.', 'add-mppreference set-mppreference': 'Changes the settings of Windows Defender, your antivirus.', 'netsh new-netfirewallrule ufw iptables set-netfirewallprofile set-dnsclientserveraddress networksetup': 'Changes network or firewall settings.',
  'vssadmin wbadmin bcdedit': 'Changes Windows backups or how Windows starts.', 'shutdown reboot restart-computer stop-computer': 'Turns off or restarts the computer.', 'xattr': 'Changes hidden labels on a Mac file, like the one that says it came from the internet.', 'spctl csrutil': 'Changes the security checks of a Mac.',
  'defaults': 'Changes Mac settings.', 'security': 'Works with the saved passwords and certificates on a Mac.', 'cmdkey': 'Works with passwords saved in Windows.', 'dscl': 'Works with the users on a Mac.', 'history clear-history': 'Works with the list of commands you ran.',
  'ipconfig ifconfig ip ping tracert traceroute netstat nslookup dig host test-netconnection get-dnsclientserveraddress get-netadapter': 'Shows or tests network information{to}.', 'finger': 'An old tool that asks another computer for text{to}. Almost nothing uses it today except malware.', 'nc ncat netcat telnet socat': 'Opens a direct connection to another computer.', 'ssh': 'Signs in to another computer.',
  'whoami hostname systeminfo uname get-computerinfo ver id': 'Shows information about this computer or user.', 'sleep timeout start-sleep wait pause': 'Waits.', 'cls clear exit clear-host return': 'Clears or closes the window.',
  'export set setx alias unset declare': 'Keeps a value or a setting for later.', 'new-object': 'Makes a helper object, often to download something{to}.', 'add-type': 'Adds extra code to PowerShell.', 'foreach-object % foreach for while if then else fi do done where-object ? select-object select try catch trap test [ [[ true': 'Repeats, checks or picks something.',
  'slmgr': 'Changes how Windows is activated.', 'msg': 'Shows a message window.', 'wsl': 'Starts Linux inside Windows.',
};

// Windows programs that open the file you give them. A part of the patterns in command.js.
export const STARTERS = 'start-process|start|saps|call|wscript|cscript|mshta|rundll32|regsvr32';

// Extra words for an option, when that option is in the part. Programs, then [what to look for, what it means].
export const OPTIONS = [
  [/^(powershell|pwsh|conhost|cmd|start|start-process|saps)$/, [
    [/\s[-/]w\w*\s+(h\w*|1)\b|--headless|\s\/min\b/i, 'The window is hidden, so you would not see it.'],
    [/\s[-/]e(n|nc|nco\w*|c)?\s+[\w+/=]{16,}/i, 'The real command is written in code.'],
    [/\s[-/](ep|ex\w*)\s+(bypass|unrestricted)/i, 'It skips the check on which scripts may run.'],
    [/-verb\s+runas/i, 'It asks for full control of the PC.']]],
  [/^(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)$/, [
    [/\s-\w*k\b|--insecure|--no-check-certificate/, 'It does not check that the website is the real one.'],
    [/\s(-[FTd]|--data\S*|--form|--upload-file|--post-file\S*)[\s@'"]|-[Mm]ethod\s+[Pp][Oo][Ss][Tt]/, 'It also sends something to that address.'],
    [/\s-(\w*[oO]|OutFile)\b|--output/, 'It saves it as a file.']]],
  [/^(rm|del|erase|rmdir|rd|remove-item|ri)$/, [[/\s-\w*r|\/s\b|-recurse/i, 'It takes everything inside the folder too.'], [/\s-\w*f|\/q\b|-force/i, 'It does not ask first.']]],
  [/^(msiexec)$/, [[/\/q|\/passive/i, 'It installs without showing you anything.']]],
  [/^(npm|pnpm|yarn)$/, [[/\s(-g|--global)\b/, 'It installs for the whole computer.']]],
  [/^(chmod)$/, [[/\+x|7\d\d/, 'It lets a file run as a program.']]],
];

// PowerShell can also call Windows directly, without a program name.
export const PHRASES = [
  [/downloadstring|downloadfile|downloaddata|openread/i, 'Gets something{to}.'],
  [/frombase64string/i, 'Turns coded text into normal text.'],
  [/securityprotocol/i, 'Picks a newer kind of secure connection.'],
  [/\[scriptblock\]::create|\.invoke\(|invokecommand/i, 'Runs text as a command.'],
  [/reflection\.assembly|\[assembly\]/i, 'Loads a program straight into memory, without a file.'],
  [/^\$[\w:]+\s*[+]?=/, 'Keeps something for a later part to use.'],
  [/^[A-Za-z_]\w*=\S*$/, 'Keeps a value for a later part to use.'],
];

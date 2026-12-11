import { describe, expect, it } from 'vitest';
import { buildSshCommandArgs } from '../../src/main/db/ssh-tunnel';

describe('ssh-tunnel', () => {
  it('builds safe OpenSSH port-forwarding arguments with key path and custom port', () => {
    const args = buildSshCommandArgs({
      localPort: 54321,
      targetHost: '10.0.1.5',
      targetPort: 5432,
      sshHost: 'bastion.example.com',
      sshPort: 2222,
      sshUsername: 'ubuntu',
      sshKeyPath: 'C:\\Users\\dev\\.ssh\\id_ed25519',
    });

    expect(args).toContain('-N');
    expect(args).toContain('127.0.0.1:54321:10.0.1.5:5432');
    expect(args).toContain('-p');
    expect(args).toContain('2222');
    expect(args).toContain('-i');
    expect(args).toContain('C:\\Users\\dev\\.ssh\\id_ed25519');
    expect(args[args.length - 1]).toBe('ubuntu@bastion.example.com');
  });
});

import { describe, expect, it } from 'vitest';
import { leaksIdentity, nameParts, redactIdentity, redactResume, type Identity } from './redact';

const id: Identity = {
  fullName: 'Ananya Rao',
  githubUsername: 'ananya-r-demo',
  email: 'ananya.rao@example.com',
  phone: '+91 98765 43210',
  college: 'Example Institute of Technology',
};

describe('nameParts', () => {
  it('keeps the full name and parts of 3+ letters', () => {
    expect(nameParts('Ananya R.')).toEqual(['Ananya R.', 'Ananya']);
  });
});

describe('repo files vs resume text', () => {
  const code = [
    '// Author: Ananya Rao <ananya.rao@example.com>, 98765-43210',
    '// Built at Example Institute of Technology',
    "const API = 'https://api.example.com/slots'; // see https://github.com/ananya-r-demo/slot-booker",
    "const KITCHENS = ['Pune', 'Mumbai'];",
    'function program() { return ram + 1; }',
  ].join('\n');

  it('REPO FILES: removes only the builder identity, keeps URLs and city names', () => {
    const r = redactIdentity(code, id);
    expect(r.text).not.toContain('Ananya');
    expect(r.text).not.toContain('ananya.rao@example.com');
    expect(r.text).not.toContain('98765-43210');
    expect(r.text).not.toContain('Example Institute of Technology');
    expect(r.text).not.toContain('ananya-r-demo');
    // meaning of the code is preserved
    expect(r.text).toContain("'https://api.example.com/slots'");
    expect(r.text).toContain('https://github.com/[redacted]/slot-booker');
    expect(r.text).toContain("['Pune', 'Mumbai']");
    expect(r.text).toContain('function program() { return ram + 1; }');
    expect(r.count).toBeGreaterThanOrEqual(5);
  });

  it('RESUME TEXT: also removes every email, phone, URL and Indian place', () => {
    const resume = [
      'Ananya Rao · Pune, Maharashtra · ananya.rao@example.com · +91 98765 43210',
      'linkedin.com/in/someone · https://portfolio.example.dev',
      'B.Tech, Example Institute of Technology, 2025. Contact: other.person@mail.com, 022 2345 6789',
      'Interned at a startup in Bengaluru. Skills: TypeScript, React, SQL. Won 2024 hackathon.',
    ].join('\n');
    const r = redactResume(resume, id);
    for (const gone of ['Ananya', 'Pune', 'Maharashtra', 'Bengaluru', 'example.com', 'linkedin.com', 'portfolio.example.dev', 'other.person@mail.com', '98765', '2345 6789', 'Example Institute']) {
      expect(r.text).not.toContain(gone);
    }
    // useful signal survives
    expect(r.text).toContain('Skills: TypeScript, React, SQL');
    expect(r.text).toContain('2025');
    expect(r.text).toContain('2024 hackathon');
  });

  it('REPO FILES: a lowercase name in a comment is still removed', () => {
    const sneha = { fullName: 'Sneha Kulkarni', email: 'sneha.k@example.com', phone: '9876501234' };
    const r = redactIdentity('// made by sneha kulkarni  sneha.k@example.com  ph 9876501234\nconst KULKARNI_MODE = 1;', sneha);
    expect(r.text).toBe('// made by [redacted]  [redacted]  ph [redacted]\nconst [redacted]_MODE = 1;'.replace('[redacted]_MODE', 'KULKARNI_MODE'));
    expect(leaksIdentity(r.text, sneha, { caseSensitiveNames: true })).toBeNull();
    expect(leaksIdentity('// thanks sneha', sneha, { caseSensitiveNames: true })).toBe('sneha');
  });

  it('RESUME TEXT: bare domains and wrapped URL tails go, tech names stay', () => {
    const r = redactResume('Site: https://rohan-das-\ndemo.example.dev · rohandas.dev · me.github.io/x\nSkills: Node.js, Next.js, ASP.NET, socket.io, B.Tech, Vue.js', {});
    expect(r.text).toBe('Site: [redacted]\n[redacted] · [redacted] · [redacted]\nSkills: Node.js, Next.js, ASP.NET, socket.io, B.Tech, Vue.js');
    // a name inside a wrapped link must not break the link pattern
    expect(redactResume('https://farah-\nqureshi-demo.example.dev', { fullName: 'Farah Qureshi' }).text).toBe('[redacted]\n[redacted]');
  });

  it('the same URL and city survive in code but not in a resume', () => {
    const line = 'Deployed to https://slots.example.app for kitchens in Pune';
    expect(redactIdentity(line, id).text).toBe(line);
    expect(redactResume(line, id).text).toBe('Deployed to [redacted] for kitchens in [redacted]');
  });
});

describe('leaksIdentity', () => {
  it('finds a surviving name or handle', () => {
    expect(leaksIdentity('by Ananya', id)).toBe('Ananya');
    expect(leaksIdentity('github.com/ananya-r-demo', id)).toBe('ananya-r-demo');
    expect(leaksIdentity(redactResume('Ananya Rao, ananya-r-demo', id).text, id)).toBeNull();
  });
  it('in code mode, ordinary lowercase words are not treated as the name', () => {
    const harsh = { fullName: 'Harsh V.' };
    expect(leaksIdentity('// a harsh penalty for overbooking', harsh, { caseSensitiveNames: true })).toBeNull();
    expect(leaksIdentity('// author: Harsh', harsh, { caseSensitiveNames: true })).toBe('Harsh');
    expect(redactIdentity('// a harsh penalty, by Harsh', harsh).text).toBe('// a harsh penalty, by [redacted]');
  });
});

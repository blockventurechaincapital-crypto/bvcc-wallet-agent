'use client'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { isAddress } from 'viem'
import { addressBook, type AddressEntry } from '@/lib/addressBook'
import { useI18n } from '@/lib/i18n/I18nContext'
import { useWalletType } from '@/lib/useWalletType'
import { saveContactOnDevice, saveContactsOnDevice, useQuantumWalletRecord } from '@/lib/quantum/wallet'
import { useDeviceContacts } from '@/lib/quantum/device'
import { contactNameOk } from '@/lib/quantum/eth.js'
import { quantumErrorText } from '@/lib/quantum/errors'

const COLORS = {
  bg: '#06080f',
  card: '#0d1117',
  border: 'rgba(255,255,255,0.07)',
  gold: '#D4AF37',
  textPrimary: '#f0f4f8',
  textSecondary: '#8892a4',
  textSubtle: '#4a5568',
  danger: '#fc8181',
}

function IconBack() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H5M12 5l-7 7 7 7" />
    </svg>
  )
}

function IconBook() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  )
}

function IconCopy() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function IconCheck() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function IconSend() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  )
}

function IconTrash() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

/** A name the device accepts (eth.js contactNameOk), close to `name`: no accents, no other symbols, at most
 *  20 characters, cut after a whole word when it is longer. */
function deviceNameFor(name: string): string {
  const clean = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .\-_'&#+()/]/g, ' ')
    .replace(/ +/g, ' ').trim()
  if (clean.length <= 20) return clean
  const cut = clean.slice(0, 21).lastIndexOf(' ')
  return (cut > 0 ? clean.slice(0, cut) : clean.slice(0, 20)).trim()
}

export default function AddressBookPage() {
  const router = useRouter()
  const { t } = useI18n()
  const [entries, setEntries] = useState<AddressEntry[]>([])
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [formError, setFormError] = useState('')
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null)
  // BVCC Quantum Wallet: contacts saved on the device (firmware 1.3.3)
  const { walletType } = useWalletType()
  const quantumRecord = useQuantumWalletRecord()
  const deviceContacts = useDeviceContacts()
  const isQuantum = walletType === 2 && quantumRecord !== null
  const [deviceDraft, setDeviceDraft] = useState<{ address: string; name: string } | null>(null)
  const [deviceBusy, setDeviceBusy] = useState<string | null>(null)
  const [deviceMsg, setDeviceMsg] = useState<{ address: string; text: string; ok: boolean } | null>(null)
  const onDevice = (addr: string) => deviceContacts?.find(c => c.address.toLowerCase() === addr.toLowerCase())

  useEffect(() => {
    setEntries(addressBook.getAll())
  }, [])

  const refresh = () => setEntries(addressBook.getAll())

  const nameValid = name.trim().length > 0
  const addressValid = isAddress(address)

  const handleAdd = () => {
    setFormError('')
    if (!nameValid) { setFormError(t('addressbook.errorNameEmpty')); return }
    if (!addressValid) { setFormError(t('addressbook.errorInvalidAddress')); return }
    try {
      addressBook.add(name.trim(), address)
      setName('')
      setAddress('')
      setShowForm(false)
      refresh()
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : t('addressbook.errorSave'))
    }
  }

  const handleRemove = (entry: AddressEntry) => {
    if (!window.confirm(t('addressbook.confirmDelete').replace('{name}', entry.name))) return
    addressBook.remove(entry.address)
    refresh()
  }

  const handleCopy = (addr: string) => {
    navigator.clipboard.writeText(addr)
    setCopiedAddress(addr)
    setTimeout(() => setCopiedAddress(null), 2000)
  }

  const handleSend = (entry: AddressEntry) => {
    router.push(`/wallet/send?to=${entry.address}&name=${encodeURIComponent(entry.name)}`)
  }

  // The device shows the name and the full address and stores the contact only after HOLD SAVE.
  const saveToDevice = async (addr: string, contactName: string) => {
    if (!quantumRecord) return
    if (!contactNameOk(contactName)) {
      setDeviceDraft({ address: addr, name: deviceNameFor(contactName) })
      setDeviceMsg({ address: addr, text: t('addressbook.deviceNameHint'), ok: false })
      return
    }
    setDeviceBusy(addr)
    setDeviceMsg(null)
    try {
      await saveContactOnDevice({ record: quantumRecord, address: addr, name: contactName })
      setDeviceDraft(null)
      setDeviceMsg({ address: addr, text: t('addressbook.deviceSaved'), ok: true })
    } catch (e: unknown) {
      setDeviceMsg({ address: addr, text: quantumErrorText(t, e), ok: false })
    } finally {
      setDeviceBusy(null)
    }
  }

  // Every contact of this book that the device does not have yet, with a name it accepts.
  const missing = isQuantum && deviceContacts
    ? entries.filter(e => !onDevice(e.address) && e.address.toLowerCase() !== quantumRecord?.wallet.toLowerCase())
      .map(e => ({ address: e.address, name: contactNameOk(e.name) ? e.name : deviceNameFor(e.name) }))
      .filter((e, i, all) => contactNameOk(e.name) && all.findIndex(o => o.name.toLowerCase() === e.name.toLowerCase()) === i)
    : []
  const saveAllToDevice = async () => {
    if (!quantumRecord || missing.length === 0) return
    setDeviceBusy('all')
    setDeviceMsg(null)
    try {
      await saveContactsOnDevice({ record: quantumRecord, list: missing.slice(0, 32) })
      setDeviceMsg({ address: 'all', text: t('addressbook.deviceSavedAll', { n: Math.min(missing.length, 32) }), ok: true })
    } catch (e: unknown) {
      setDeviceMsg({ address: 'all', text: quantumErrorText(t, e), ok: false })
    } finally {
      setDeviceBusy(null)
    }
  }

  const deviceOnly = isQuantum && deviceContacts
    ? deviceContacts.filter(c => !entries.some(e => e.address.toLowerCase() === c.address.toLowerCase()))
    : []

  const cancelForm = () => {
    setShowForm(false)
    setName('')
    setAddress('')
    setFormError('')
  }

  return (
    <main style={{
      minHeight: '100vh',
      backgroundColor: COLORS.bg,
      padding: '32px 24px',
      paddingBottom: '80px',
      maxWidth: '480px',
    }}>
      {/* Back */}
      <button
        onClick={() => router.back()}
        style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          background: 'transparent', border: 'none', cursor: 'pointer',
          color: COLORS.textSecondary, fontSize: '13px', padding: '0',
          marginBottom: '28px',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = COLORS.textPrimary)}
        onMouseLeave={e => (e.currentTarget.style.color = COLORS.textSecondary)}
      >
        <IconBack />
        {t('addressbook.backBtn')}
      </button>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ color: COLORS.gold }}><IconBook /></span>
          <h1 style={{ fontSize: '20px', fontWeight: '600', color: COLORS.textPrimary, letterSpacing: '-0.02em', margin: 0 }}>
            {t('addressbook.title')}
          </h1>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              padding: '8px 14px', backgroundColor: COLORS.gold,
              border: 'none', borderRadius: '6px',
              color: '#000', fontSize: '12.5px', fontWeight: '600', cursor: 'pointer',
            }}
          >
            <IconPlus />
            {t('addressbook.addContact')}
          </button>
        )}
      </div>

      {/* Inline add form */}
      {showForm && (
        <div style={{
          backgroundColor: COLORS.card,
          border: `1px solid rgba(212,175,55,0.2)`,
          borderRadius: '8px',
          padding: '20px',
          marginBottom: '20px',
        }}>
          <p style={{ fontSize: '13px', fontWeight: '600', color: COLORS.textPrimary, margin: '0 0 16px' }}>
            {t('addressbook.newContact')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ fontSize: '11px', color: COLORS.textSubtle, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
                {t('addressbook.nameLabel')}
              </label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('addressbook.namePlaceholder')}
                autoFocus
                style={{
                  width: '100%', padding: '10px 12px', boxSizing: 'border-box',
                  backgroundColor: '#06080f',
                  border: `1px solid ${name.length > 0 ? (nameValid ? 'rgba(104,211,145,0.35)' : 'rgba(252,129,129,0.35)') : COLORS.border}`,
                  borderRadius: '6px', color: COLORS.textPrimary, fontSize: '13px', outline: 'none',
                }}
              />
            </div>
            <div>
              <label style={{ fontSize: '11px', color: COLORS.textSubtle, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
                {t('addressbook.addressLabel')}
              </label>
              <input
                type="text"
                value={address}
                onChange={e => setAddress(e.target.value)}
                placeholder="0x..."
                style={{
                  width: '100%', padding: '10px 12px', boxSizing: 'border-box',
                  backgroundColor: '#06080f',
                  border: `1px solid ${address.length > 0 ? (addressValid ? 'rgba(104,211,145,0.35)' : 'rgba(252,129,129,0.35)') : COLORS.border}`,
                  borderRadius: '6px', color: COLORS.textPrimary, fontSize: '13px', fontFamily: 'monospace', outline: 'none',
                }}
              />
            </div>
            {formError && (
              <p style={{ margin: 0, fontSize: '12px', color: COLORS.danger }}>{formError}</p>
            )}
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                onClick={handleAdd}
                style={{
                  flex: 1, padding: '10px',
                  backgroundColor: COLORS.gold, border: 'none', borderRadius: '6px',
                  color: '#000', fontSize: '13px', fontWeight: '600', cursor: 'pointer',
                  opacity: nameValid && addressValid ? 1 : 0.45,
                }}
              >
                {t('addressbook.saveBtn')}
              </button>
              <button
                onClick={cancelForm}
                style={{
                  flex: 1, padding: '10px',
                  backgroundColor: 'transparent', border: `1px solid ${COLORS.border}`, borderRadius: '6px',
                  color: COLORS.textSecondary, fontSize: '13px', cursor: 'pointer',
                }}
              >
                {t('addressbook.cancelBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BVCC Quantum Wallet: contacts on the device */}
      {isQuantum && (
        <div style={{
          backgroundColor: 'rgba(212,175,55,0.05)', border: '1px solid rgba(212,175,55,0.2)', borderRadius: '8px',
          padding: '12px 14px', marginBottom: '16px',
        }}>
          <p style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 600, color: COLORS.gold }}>{t('addressbook.deviceTitle')}</p>
          <p style={{ margin: 0, fontSize: '12px', color: COLORS.textSecondary, lineHeight: 1.6 }}>{t('addressbook.deviceIntro')}</p>
          {deviceContacts === null && (
            <p style={{ margin: '8px 0 0', fontSize: '12px', color: COLORS.textSubtle }}>{t('addressbook.deviceConnect')}</p>
          )}
          {missing.length > 1 && (
            <button
              onClick={saveAllToDevice}
              disabled={deviceBusy !== null}
              style={{ marginTop: '10px', padding: '6px 12px', borderRadius: '6px', border: 'none', backgroundColor: COLORS.gold, color: '#000', fontSize: '12px', fontWeight: 600, cursor: deviceBusy ? 'wait' : 'pointer' }}
            >
              {deviceBusy === 'all' ? t('addressbook.deviceSaving') : t('addressbook.deviceSaveAll', { n: Math.min(missing.length, 32) })}
            </button>
          )}
          {deviceMsg?.address === 'all' && (
            <p style={{ margin: '6px 0 0', fontSize: '11px', lineHeight: 1.5, color: deviceMsg.ok ? '#68d391' : '#f0a35a' }}>{deviceMsg.text}</p>
          )}
          {deviceOnly.length > 0 && (
            <div style={{ marginTop: '10px' }}>
              <p style={{ margin: '0 0 4px', fontSize: '12px', color: COLORS.textSecondary }}>{t('addressbook.deviceOnly')}</p>
              {deviceOnly.map(c => (
                <div key={c.address} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '4px 0' }}>
                  <span style={{ fontSize: '12px', color: COLORS.textPrimary, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.name} <span style={{ fontFamily: 'monospace', color: COLORS.textSecondary }}>{c.address.slice(0, 6)}...{c.address.slice(-4)}</span>
                  </span>
                  <button
                    onClick={() => { addressBook.add(c.name, c.address); refresh() }}
                    style={{ flexShrink: 0, padding: '4px 8px', borderRadius: '5px', border: `1px solid ${COLORS.border}`, backgroundColor: 'transparent', color: COLORS.gold, fontSize: '11px', cursor: 'pointer' }}
                  >
                    {t('addressbook.deviceAddLocal')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* List */}
      {entries.length === 0 ? (
        <div style={{
          textAlign: 'center', padding: '48px 0',
          color: COLORS.textSubtle, fontSize: '13px',
        }}>
          {t('addressbook.emptyState')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {entries.map(entry => (
            <div
              key={entry.address}
              style={{
                backgroundColor: COLORS.card,
                border: `1px solid ${COLORS.border}`,
                borderRadius: '8px',
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              {/* Info */}
              <div style={{ minWidth: 0, flex: 1 }}>
                <p style={{ margin: '0 0 3px', fontSize: '14px', fontWeight: '600', color: COLORS.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {entry.name}
                </p>
                <p style={{ margin: 0, fontSize: '11px', fontFamily: 'monospace', color: COLORS.textSecondary }}>
                  {entry.address.slice(0, 6)}...{entry.address.slice(-4)}
                </p>
                {isQuantum && (() => {
                  const saved = onDevice(entry.address)
                  const draft = deviceDraft?.address === entry.address ? deviceDraft : null
                  const msg = deviceMsg?.address === entry.address ? deviceMsg : null
                  return (
                    <div style={{ marginTop: '6px' }}>
                      {saved && !draft ? (
                        <span style={{ fontSize: '11px', color: '#68d391' }}>
                          ✓ {t('addressbook.deviceOn')}{saved.name !== entry.name ? ' ' + t('addressbook.deviceAs', { name: saved.name }) : ''}
                        </span>
                      ) : !draft && (
                        <button
                          onClick={() => saveToDevice(entry.address, entry.name)}
                          disabled={deviceBusy !== null}
                          style={{ padding: '4px 8px', borderRadius: '5px', border: '1px solid rgba(212,175,55,0.35)', backgroundColor: 'transparent', color: COLORS.gold, fontSize: '11px', cursor: deviceBusy ? 'wait' : 'pointer' }}
                        >
                          {deviceBusy === entry.address ? t('addressbook.deviceSaving') : t('addressbook.deviceSave')}
                        </button>
                      )}
                      {draft && (
                        <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                          <input
                            value={draft.name}
                            maxLength={20}
                            onChange={(ev) => setDeviceDraft({ address: entry.address, name: ev.target.value })}
                            style={{ flex: 1, minWidth: 0, padding: '5px 8px', borderRadius: '5px', border: `1px solid ${COLORS.border}`, backgroundColor: COLORS.bg, color: COLORS.textPrimary, fontSize: '12px' }}
                          />
                          <span style={{ alignSelf: 'center', fontSize: '11px', fontFamily: 'monospace', color: contactNameOk(draft.name) ? COLORS.textSecondary : '#f0a35a' }}>
                            {draft.name.length}/20
                          </span>
                          <button
                            onClick={() => saveToDevice(entry.address, draft.name)}
                            disabled={deviceBusy !== null || !contactNameOk(draft.name)}
                            style={{ padding: '5px 10px', borderRadius: '5px', border: 'none', backgroundColor: COLORS.gold, color: '#000', fontSize: '11px', fontWeight: 600, cursor: 'pointer', opacity: contactNameOk(draft.name) ? 1 : 0.5 }}
                          >
                            {deviceBusy === entry.address ? t('addressbook.deviceSaving') : t('addressbook.deviceSave')}
                          </button>
                          <button
                            onClick={() => { setDeviceDraft(null); setDeviceMsg(null) }}
                            style={{ padding: '5px 8px', borderRadius: '5px', border: `1px solid ${COLORS.border}`, backgroundColor: 'transparent', color: COLORS.textSecondary, fontSize: '11px', cursor: 'pointer' }}
                          >
                            {t('addressbook.cancelBtn')}
                          </button>
                        </div>
                      )}
                      {msg && (
                        <p style={{ margin: '4px 0 0', fontSize: '11px', lineHeight: 1.5, color: msg.ok ? '#68d391' : '#f0a35a', whiteSpace: 'normal' }}>{msg.text}</p>
                      )}
                    </div>
                  )
                })()}
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                {/* Copy */}
                <button
                  onClick={() => handleCopy(entry.address)}
                  title={t('addressbook.titleCopyAddress')}
                  style={{
                    padding: '7px', borderRadius: '5px', border: `1px solid ${COLORS.border}`,
                    backgroundColor: 'transparent', cursor: 'pointer',
                    color: copiedAddress === entry.address ? '#68d391' : COLORS.textSecondary,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {copiedAddress === entry.address ? <IconCheck /> : <IconCopy />}
                </button>

                {/* Send */}
                <button
                  onClick={() => handleSend(entry)}
                  title={t('addressbook.titleSend')}
                  style={{
                    padding: '7px', borderRadius: '5px', border: `1px solid ${COLORS.border}`,
                    backgroundColor: 'transparent', cursor: 'pointer',
                    color: COLORS.gold,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <IconSend />
                </button>

                {/* Delete */}
                <button
                  onClick={() => handleRemove(entry)}
                  title={t('addressbook.titleDelete')}
                  style={{
                    padding: '7px', borderRadius: '5px', border: '1px solid rgba(252,129,129,0.15)',
                    backgroundColor: 'transparent', cursor: 'pointer',
                    color: COLORS.danger,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <IconTrash />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}

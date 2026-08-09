import nodemailer from 'nodemailer'

export interface EmailAttachment {
  filename: string
  content: Buffer
}

export interface SendEmailInput {
  gmailAddress: string
  appPassword: string
  to: string
  subject: string
  text: string
  attachments?: EmailAttachment[]
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: input.gmailAddress, pass: input.appPassword }
  })

  await transporter.sendMail({
    from: input.gmailAddress,
    to: input.to,
    subject: input.subject,
    text: input.text,
    attachments: input.attachments
  })
}

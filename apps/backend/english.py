def english(s):
    start=s.index('_De={bs:{translation:')+len('_De={')
    en=s.index('en:{translation:{$schema:',start)
    end=s.index(',es:{translation:',en)
    after=s.index('},cq=3,lq=20,vDe=',end)
    s=s[:start]+s[en:end]+s[after:]
    start=s.index('pS=[{code:`bs`,display_name:')
    after=s.index('];function Bme',start)
    s=s[:start]+'pS=[{code:`en`,display_name:`English (US)`,ltr:!0,date_locale:I9},{code:`enGB`,display_name:`English (UK)`,ltr:!0,date_locale:Sde}'+s[after:]
    for a,b in [
      ('...uhe,resources:t,supportedLngs:Object.keys(t)','...uhe,resources:{en:t.en,enGB:t.enGB},supportedLngs:[`en`,`enGB`]'),
      ('`/admin/locales`,{headers:t,query:e}', '`/admin/locales`,{headers:t,query:{...e,code:[`en-US`,`en-GB`]}}')]:
        assert s.count(a)==1
        s=s.replace(a,b)
    assert s.count(':{translation:{$schema:')==2
    return s
